"""Bounded, portable SQL analytics over real cached jobs and the caller's tracker."""

import csv
import io
import math
import calendar
from collections import Counter, defaultdict
from statistics import median
from typing import Literal

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_claims
from app.models import Application, ApplicationEvent
from app.workspace_models import JobPosting
from app.routers.applications import funnel, resume_performance
from app.services.roles import role_predicate

router = APIRouter(prefix="/analytics", tags=["analytics"])


def market_query(db, source="", work_mode="all", q="", location=""):
    query = db.query(JobPosting).filter(JobPosting.is_real.is_(True))
    if source:
        query = query.filter(JobPosting.source == source)
    if work_mode != "all":
        query = query.filter(JobPosting.remote.is_(work_mode == "remote"))
    if location.strip():
        place = (
            "%"
            + location.strip()
            .replace("\\", "\\\\")
            .replace("%", "\\%")
            .replace("_", "\\_")
            + "%"
        )
        query = query.filter(JobPosting.location.ilike(place, escape="\\"))
    if q.strip():
        role = role_predicate(JobPosting.title, q)
        if role is not None:
            return query.filter(role)
        term = (
            "%"
            + q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            + "%"
        )
        query = query.filter(
            JobPosting.title.ilike(term, escape="\\")
            | JobPosting.description.ilike(term, escape="\\")
        )
    return query


def percent(count, total):
    return round(count / total * 100, 1) if total else 0


def wilson(successes, total):
    if not total:
        return [0, 0]
    z, p = 1.96, successes / total
    denominator = 1 + z * z / total
    middle = (p + z * z / (2 * total)) / denominator
    margin = (
        z * math.sqrt(p * (1 - p) / total + z * z / (4 * total * total)) / denominator
    )
    return [
        round(max(0, middle - margin) * 100, 1),
        round(min(1, middle + margin) * 100, 1),
    ]


@router.get("/dashboard")
def dashboard(
    source: str = Query("", max_length=80),
    work_mode: Literal["all", "remote", "onsite"] = "all",
    q: str = Query("", max_length=100),
    location: str = Query("", max_length=150),
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    query = market_query(db, source, work_mode, q, location)
    total = query.count()
    remote = query.filter(JobPosting.remote.is_(True)).count()
    companies = (
        query.filter(func.trim(JobPosting.company_name) != "")
        .with_entities(
            func.count(func.distinct(func.lower(func.trim(JobPosting.company_name))))
        )
        .scalar()
        or 0
    )
    source_rows = (
        query.with_entities(JobPosting.source, func.count())
        .group_by(JobPosting.source)
        .order_by(func.count().desc())
        .all()
    )
    company_rows = (
        query.with_entities(func.min(JobPosting.company_name), func.count())
        .group_by(func.lower(func.trim(JobPosting.company_name)))
        .order_by(func.count().desc(), func.min(JobPosting.company_name))
        .limit(12)
        .all()
    )
    locations = (
        query.with_entities(JobPosting.location, func.count())
        .group_by(JobPosting.location)
        .order_by(func.count().desc())
        .limit(10)
        .all()
    )
    months = (
        query.with_entities(JobPosting.posted_month, func.count())
        .filter(JobPosting.posted_month.is_not(None))
        .group_by(JobPosting.posted_month)
        .order_by(JobPosting.posted_month)
        .all()
    )
    # The feeds are capped on ingestion. Only the JSON skill column is read for this portable calculation.
    skill_lists = query.with_entities(JobPosting.required_skills).all()
    skill_counts = Counter(
        skill
        for (skills,) in skill_lists
        for skill in {
            value.strip().casefold() for value in (skills or []) if value.strip()
        }
    )
    skills_present = sum(bool(skills) for (skills,) in skill_lists)
    salary_present = query.filter(
        JobPosting.salary_text.is_not(None), JobPosting.salary_text != ""
    ).count()
    dated = sum(count for _, count in months)
    latest = query.with_entities(func.max(JobPosting.fetched_at)).scalar()
    user_id = claims["sub"]
    applications = db.query(Application).filter(Application.user_id == user_id).all()
    response_stages = {"assessment", "interview_invite", "next_round", "offer"}
    event_rows = (
        db.query(
            ApplicationEvent.application_id,
            ApplicationEvent.status,
            ApplicationEvent.occurred_at,
        )
        .join(Application, ApplicationEvent.application_id == Application.id)
        .filter(Application.user_id == user_id)
        .all()
    )
    positive_ids, response_ids, first_response = set(), set(), {}
    for application_id, status, occurred_at in event_rows:
        if status in response_stages:
            positive_ids.add(application_id)
        if status in response_stages | {"rejected"}:
            response_ids.add(application_id)
            if (
                application_id not in first_response
                or occurred_at < first_response[application_id]
            ):
                first_response[application_id] = occurred_at
    days = []
    cohorts = defaultdict(lambda: {"applications": 0, "positive_responses": 0})
    for application in applications:
        cohort = cohorts[application.applied_at.strftime("%Y-%m")]
        cohort["applications"] += 1
        cohort["positive_responses"] += application.id in positive_ids
        if application.id in first_response:
            elapsed = (
                first_response[application.id].replace(tzinfo=None)
                - application.applied_at.replace(tzinfo=None)
            ).total_seconds() / 86400
            if elapsed >= 0:
                days.append(elapsed)
    versions = resume_performance(claims=claims, db=db)
    for version in versions:
        version["response_interval_95"] = wilson(
            version["positive_responses"], version["applications"]
        )
    return {
        "market": {
            "postings": total,
            "companies": companies,
            "remote_percent": percent(remote, total),
            "distinct_skills": len(skill_counts),
            "latest_fetch": latest.isoformat() if latest else None,
            "sources": [
                {"label": label or "Unknown", "count": count}
                for label, count in source_rows
            ],
            "companies_top": [
                {"label": label or "Unspecified", "count": count}
                for label, count in company_rows
            ],
            "locations": [
                {"label": label or "Unspecified", "count": count}
                for label, count in locations
            ],
            "posting_months": [
                {
                    "label": calendar.month_abbr[month] + " (year unavailable)"
                    if 1 <= month <= 12
                    else f"{month // 100}-{month % 100:02}",
                    "count": count,
                }
                for month, count in months
            ],
            "skills": [
                {
                    "label": label.upper()
                    if label in {"sql", "aws", "gcp", "api", "ai"}
                    else label.title(),
                    "count": count,
                    "share": percent(count, total),
                }
                for label, count in skill_counts.most_common(15)
            ],
            "quality": {
                "skills_present": skills_present,
                "salary_text_present": salary_present,
                "posting_date_present": dated,
                "total": total,
            },
        },
        "personal": {
            "total": len(applications),
            "positive_responses": len(positive_ids),
            "response_rate": percent(len(response_ids), len(applications)),
            "median_response_days": round(median(days), 1) if days else None,
            "response_time_sample": len(days),
            "current_status": [
                {"label": status, "count": count}
                for status, count in Counter(
                    a.status for a in applications
                ).most_common()
            ],
            "funnel": funnel(claims=claims, db=db),
            "resume_versions": versions,
            "cohorts": [
                {
                    "month": month,
                    **values,
                    "response_rate": percent(
                        values["positive_responses"], values["applications"]
                    ),
                }
                for month, values in sorted(cohorts.items())
            ],
        },
        "available_sources": [
            value
            for (value,) in db.query(JobPosting.source)
            .filter(JobPosting.is_real.is_(True))
            .distinct()
            .order_by(JobPosting.source)
            .all()
        ],
        "available_locations": [
            value
            for (value,) in db.query(JobPosting.location)
            .filter(JobPosting.is_real.is_(True), func.trim(JobPosting.location) != "")
            .distinct()
            .order_by(JobPosting.location)
            .limit(100)
            .all()
        ],
        "notes": [
            "Market charts describe cached source feeds, not the entire job market.",
            "Skills count each job once per skill; missing tags are not treated as missing skills.",
            "Salary text is not compared across currencies or pay periods.",
            "Personal outcomes are observed associations, not a controlled resume experiment.",
            "Stage counts use recorded events; different hiring processes can skip stages.",
        ],
    }


@router.get("/export")
def export(
    dataset: Literal["jobs", "applications"] = "jobs",
    source: str = Query("", max_length=80),
    work_mode: Literal["all", "remote", "onsite"] = "all",
    q: str = Query("", max_length=100),
    location: str = Query("", max_length=150),
    claims=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    buffer = io.StringIO(newline="")
    writer = csv.writer(buffer)

    def safe(value):
        text = str(value) if value is not None else ""
        return "'" + text if text.lstrip().startswith(("=", "+", "-", "@")) else text

    if dataset == "jobs":
        writer.writerow(
            [
                "title",
                "company",
                "location",
                "remote",
                "source",
                "posted_month",
                "salary_text",
                "skills",
                "url",
            ]
        )
        for row in (
            market_query(db, source, work_mode, q, location)
            .order_by(JobPosting.posting_id)
            .all()
        ):
            writer.writerow(
                [
                    safe(value)
                    for value in [
                        row.title,
                        row.company_name,
                        row.location,
                        row.remote,
                        row.source,
                        row.posted_month,
                        row.salary_text,
                        ", ".join(row.required_skills or []),
                        row.url,
                    ]
                ]
            )
    else:
        writer.writerow(
            [
                "company",
                "role",
                "status",
                "resume_version",
                "applied_at",
                "updated_at",
                "source",
            ]
        )
        for row in (
            db.query(Application)
            .filter(Application.user_id == claims["sub"])
            .order_by(Application.applied_at)
            .all()
        ):
            writer.writerow(
                [
                    safe(value)
                    for value in [
                        row.company,
                        row.role,
                        row.status,
                        row.resume_version,
                        row.applied_at.isoformat(),
                        row.updated_at.isoformat(),
                        row.source,
                    ]
                ]
            )
    return Response(
        buffer.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="careerlens-{dataset}.csv"'
        },
    )
