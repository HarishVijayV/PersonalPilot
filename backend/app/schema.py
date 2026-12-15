"""Serialize additive schema setup across simultaneous serverless cold starts."""

from sqlalchemy import text

from app.db import Base, engine


def initialize_schema():
    if engine.dialect.name != "postgresql":
        Base.metadata.create_all(engine)
        return
    expected = {table.name for table in Base.metadata.sorted_tables}
    with engine.begin() as connection:
        existing = dict(
            connection.execute(
                text(
                    "SELECT c.relname, c.relrowsecurity FROM pg_class c "
                    "JOIN pg_namespace n ON n.oid = c.relnamespace "
                    "WHERE n.nspname = current_schema() AND c.relkind = 'r'"
                )
            ).all()
        )
        if all(existing.get(name) is True for name in expected):
            return
        # create_all's existence checks alone cannot prevent two processes both
        # creating a new PostgreSQL type/table. Hold a transaction-scoped lock.
        connection.execute(text("SET LOCAL lock_timeout = '15s'"))
        connection.execute(text("SELECT pg_advisory_xact_lock(1212894417)"))
        Base.metadata.create_all(connection)
        for name in expected:
            enabled = connection.execute(
                text(
                    "SELECT c.relrowsecurity FROM pg_class c "
                    "JOIN pg_namespace n ON n.oid = c.relnamespace "
                    "WHERE n.nspname = current_schema() AND c.relname = :name"
                ),
                {"name": name},
            ).scalar()
            if not enabled:
                quoted = engine.dialect.identifier_preparer.quote(name)
                connection.execute(
                    text(f"ALTER TABLE {quoted} ENABLE ROW LEVEL SECURITY")
                )
