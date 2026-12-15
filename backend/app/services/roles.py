import re

from sqlalchemy import func, or_

ROLES = {
    "dataanalyst": ["dataanalyst", "dataanalytics", "analyticsanalyst"],
    "datascientist": ["datascientist", "datascience"],
    "dataengineer": ["dataengineer", "dataengineering", "etlengineer"],
    "machinelearningengineer": ["machinelearningengineer", "mlengineer", "aiengineer"],
    "softwareengineer": [
        "softwareengineer",
        "softwaredeveloper",
        "backenddeveloper",
        "frontenddeveloper",
        "fullstackdeveloper",
    ],
    "businessanalyst": ["businessanalyst", "businessanalytics"],
    "devopsengineer": ["devops", "sitereliabilityengineer", "sreengineer"],
    "productmanager": ["productmanager", "productmanagement"],
}


def compact(value):
    return re.sub(r"[^a-z0-9]", "", value.lower())


def role_predicate(column, value):
    key = compact(value)
    aliases = next(
        (names for role, names in ROLES.items() if key == role or key in names), None
    )
    if not aliases:
        return None
    normalized = func.lower(column)
    for separator in [" ", "-", "_", "/", "\t", "\n"]:
        normalized = func.replace(normalized, separator, "")
    return or_(*(normalized.contains(alias, autoescape=True) for alias in aliases))
