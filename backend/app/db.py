from pathlib import Path

from sqlalchemy import create_engine, event
from sqlalchemy.engine import make_url
from sqlalchemy.orm import DeclarativeBase, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import settings

url = settings.database_url
if url.startswith("postgres://"):
    url = url.replace("postgres://", "postgresql+psycopg://", 1)
elif url.startswith("postgresql://"):
    url = url.replace("postgresql://", "postgresql+psycopg://", 1)
options = {"pool_pre_ping": True}
if url.startswith("sqlite"):
    database_file = make_url(url).database
    if database_file and database_file != ":memory:":
        Path(database_file).resolve().parent.mkdir(parents=True, exist_ok=True)
    options["connect_args"] = {"check_same_thread": False}
    if url in {"sqlite://", "sqlite:///:memory:"}:
        options["poolclass"] = StaticPool
else:
    options.update(pool_size=3, max_overflow=2, pool_recycle=300)
    options["connect_args"] = {"prepare_threshold": None, "connect_timeout": 15}
    if "sslmode=verify-full" in url:
        import certifi

        root = Path(__file__).resolve().parents[1] / "certs/supabase-ca.crt"
        options["connect_args"]["sslrootcert"] = (
            str(root) if ".supabase.com" in url and root.exists() else certifi.where()
        )
engine = create_engine(url, **options)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

if url.startswith("sqlite"):

    @event.listens_for(engine, "connect")
    def foreign_keys(connection, _):
        connection.execute("PRAGMA foreign_keys=ON")


class Base(DeclarativeBase):
    pass


def get_db():
    with SessionLocal() as db:
        yield db
