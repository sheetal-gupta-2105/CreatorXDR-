"""merge upstream audit logs and threat identity migrations

Revision ID: 5c29638dbd35
Revises: 46ebdddbe824, e692d1d0af59
Create Date: 2026-11-30 20:31:58.761429

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = '5c29638dbd35'
down_revision = ('46ebdddbe824', 'e692d1d0af59')
branch_labels = None
depends_on = None


def upgrade():
    pass


def downgrade():
    pass
