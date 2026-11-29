"""Operator-only database administration commands."""

from __future__ import annotations

import argparse
import sys

from app.core.config import get_settings
from app.db.session import create_database_engine, create_session_factory, database_url_for
from app.services.auth_service import promote_existing_user_to_admin


def main() -> int:
    parser = argparse.ArgumentParser(prog="athletelens-admin")
    commands = parser.add_subparsers(dest="command", required=True)
    promote = commands.add_parser("promote-admin", help="Promote an existing verified account to admin")
    promote.add_argument("--email", required=True)
    args = parser.parse_args()

    if args.command == "promote-admin":
        settings = get_settings()
        engine = create_database_engine(database_url_for(settings))
        try:
            with create_session_factory(engine)() as session:
                user_id = promote_existing_user_to_admin(session, args.email)
            print(f"Admin role granted to account {user_id}.")
            return 0
        except ValueError as exc:
            print(str(exc), file=sys.stderr)
            return 2
        finally:
            engine.dispose()
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
