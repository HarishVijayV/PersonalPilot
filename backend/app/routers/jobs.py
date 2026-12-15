import hashlib
import html
import re
from collections import Counter
from datetime import datetime, timezone

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_claims
from app.routers.settings import saved_setting, write_setting
from app.workspace_models import JobPosting
from app.services.roles import role_predicate

router = APIRouter(tags=["jobs"])


def job_out(row):
    return {
        field: getattr(row, field)
        for field in (
            "posting_id",
            "title",
            "company_name",
            "location",
            "region",
            "remote",
            "seniority",
            "salary",
            "salary_text",
            "posted_month",
            "required_skills",
            "source",
            "url",
            "is_real",
            "description",
        )
    }


def search_rows(
    db,
    q="",
    location="",
    remote_only=False,
    skill="",
    region="",
    seniority="",
    min_salary=None,
    limit=20,
    offset=0,
):
    query = db.query(JobPosting)
    if q:
        role = role_predicate(JobPosting.title, q)
        query = query.filter(role if role is not None else
            or_(
                JobPosting.title.ilike(f"%{q}%"),
                JobPosting.company_name.ilike(f"%{q}%"),
                JobPosting.description.ilike(f"%{q}%"),
            )
        )
    if location:
        query = query.filter(JobPosting.location.ilike(f"%{location}%"))
    if region:
        query = query.filter(JobPosting.region == region)
    if remote_only:
        query = query.filter(JobPosting.remote.is_(True))
    if seniority:
        query = query.filter(JobPosting.seniority == seniority)
    if skill:
        query = query.filter(JobPosting.description.ilike(f"%{skill}%"))
    if min_salary is not None:
        query = query.filter(JobPosting.salary >= min_salary)
    total = query.count()
    return {
        "total": total,
        "limit": limit,
        "offset": offset,
        "jobs": [
            job_out(row)
            for row in query.order_by(
                JobPosting.fetched_at.desc(), JobPosting.posting_id
            )
            .offset(offset)
            .limit(limit)
            .all()
        ],
    }


@router.get("/jobs/search")
def search(
    q: str = "",
    location: str = "",
    remote_only: bool = False,
    skill: str = "",
    region: str = "",
    seniority: str = "",
    min_salary: int | None = None,
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    _=Depends(get_current_claims),
    db: Session = Depends(get_db),
):
    return search_rows(
        db,
        q,
        location,
        remote_only,
        skill,
        region,
        seniority,
        min_salary,
        limit,
        offset,
    )


@router.get("/jobs/filters")
def filters(_=Depends(get_current_claims), db: Session = Depends(get_db)):
    rows = db.query(JobPosting).all()
    return {
        "skills": sorted({s for r in rows for s in r.required_skills}),
        "regions": sorted({r.region for r in rows if r.region}),
        "seniorities": sorted({r.seniority for r in rows if r.seniority}),
        "pay_bands": [],
        "source_counts": {"real": len(rows), "synthetic": 0},
    }


@router.get("/jobs/feed-status")
def feed_status(_=Depends(get_current_claims), db: Session = Depends(get_db)):
    return saved_setting(db, "job_feed_status")


def clean_html(value):
    return html.unescape(re.sub(r"<[^>]+>", " ", value or ""))[:18000]


def posting_month(item):
    value = item.get("created_at") or item.get("publication_date")
    try:
        posted = (
            datetime.fromtimestamp(value, timezone.utc)
            if isinstance(value, (int, float))
            else datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        )
        return posted.year * 100 + posted.month
    except (ValueError, TypeError, OverflowError, OSError):
        return None


@router.post("/jobs/refresh")
async def refresh(_=Depends(get_current_claims), db: Session = Depends(get_db)):
    previous = saved_setting(db, "job_feed_status")
    if previous.get("refreshed_at"):
        last = datetime.fromisoformat(previous["refreshed_at"])
        if (datetime.now(timezone.utc) - last).total_seconds() < 3600:
            return {**previous, "cached": True}
    incoming, errors = [], []
    async with httpx.AsyncClient(timeout=35, follow_redirects=False) as client:
        for source, url in [
            ("Arbeitnow", "https://www.arbeitnow.com/api/job-board-api"),
            ("Remotive", "https://remotive.com/api/remote-jobs"),
        ]:
            try:
                response = await client.get(url)
                response.raise_for_status()
                body = response.json()
                for item in body.get("data", body.get("jobs", []))[:1000]:
                    job_url = item.get("url", "")
                    if not job_url.startswith("https://"):
                        continue
                    description = clean_html(item.get("description", ""))
                    title = item.get("title", "Untitled")[:300]
                    location = item.get(
                        "location", item.get("candidate_required_location", "Remote")
                    )[:300]
                    tags = item.get("tags", [])
                    skills = tags if isinstance(tags, list) else []
                    common = [
                        "Python",
                        "SQL",
                        "Java",
                        "React",
                        "Docker",
                        "AWS",
                        "Azure",
                        "Machine Learning",
                        "FastAPI",
                        "TypeScript",
                    ]
                    skills += [
                        s
                        for s in common
                        if re.search(r"\b" + re.escape(s) + r"\b", description, re.I)
                    ]
                    incoming.append(
                        {
                            "posting_id": hashlib.sha256(
                                (source + job_url).encode()
                            ).hexdigest()[:32],
                            "title": title,
                            "company_name": item.get("company_name", "")[:300],
                            "location": location,
                            "region": "Remote"
                            if item.get("remote", source == "Remotive")
                            else location,
                            "remote": bool(item.get("remote", source == "Remotive")),
                            "seniority": next(
                                (
                                    s
                                    for s in ["Senior", "Junior", "Lead", "Intern"]
                                    if s.lower() in title.lower()
                                ),
                                None,
                            ),
                            "salary_text": str(item.get("salary", ""))[:300] or None,
                            "required_skills": sorted(set(map(str, skills)))[:25],
                            "description": description,
                            "source": source,
                            "url": job_url,
                            "is_real": True,
                            "posted_month": posting_month(item),
                        }
                    )
            except (httpx.HTTPError, ValueError, TypeError):
                errors.append(source + " is temporarily unavailable")
    for values in incoming:
        row = db.get(JobPosting, values["posting_id"])
        if row is None:
            db.add(JobPosting(**values))
        else:
            for key, value in values.items():
                setattr(row, key, value)
            row.fetched_at = datetime.now(timezone.utc)
    db.commit()
    status = {
        "refreshed_at": datetime.now(timezone.utc).isoformat(),
        "fetched": len(incoming),
        "errors": errors,
        "note": "Public feeds have incomplete geographic and salary coverage; follow the source link to verify availability.",
    }
    write_setting(db, "job_feed_status", status)
    return status


@router.get("/jobs/{posting_id}")
def get_job(
    posting_id: str, _=Depends(get_current_claims), db: Session = Depends(get_db)
):
    row = db.get(JobPosting, posting_id)
    if not row:
        raise HTTPException(404, "Job not found")
    return job_out(row)


@router.get("/analytics/{metric}")
def analytics(
    metric: str, _=Depends(get_current_claims), db: Session = Depends(get_db)
):
    rows = db.query(JobPosting).all()
    salaries = [r.salary for r in rows if r.salary is not None]
    if metric == "overview":
        return {
            "total_postings": db.query(func.count(JobPosting.posting_id)).scalar() or 0,
            "total_companies": db.query(
                func.count(func.distinct(JobPosting.company_name))
            ).scalar()
            or 0,
            "avg_salary": round(sum(salaries) / len(salaries)) if salaries else 0,
            "remote_percent": round(sum(r.remote for r in rows) / len(rows) * 100, 1)
            if rows
            else 0,
            "total_skills": len({s for r in rows for s in r.required_skills}),
            "salary_sample_size": len(salaries),
        }
    if metric == "top-skills":
        return [
            {"skill_name": key, "posting_count": count}
            for key, count in Counter(
                s for r in rows for s in r.required_skills
            ).most_common(15)
        ]
    if metric == "postings-by-month":
        return [
            {"posted_month": key, "postings": count}
            for key, count in sorted(
                Counter(r.posted_month for r in rows if r.posted_month).items()
            )
        ]
    if metric in {
        "salary-by-seniority",
        "salary-by-region",
        "salary-distribution",
        "skill-premium",
    }:
        return []
    raise HTTPException(404, "Unknown metric")
