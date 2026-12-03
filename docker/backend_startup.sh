#!/bin/sh
set -eu

alembic -c /opt/app/backend/alembic.ini upgrade head
python /opt/app/backend/scripts/seed_attractions.py

exec "$@"
