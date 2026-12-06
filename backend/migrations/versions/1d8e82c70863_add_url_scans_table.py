"""add url_scans table

Revision ID: 1d8e82c70863
Revises: 5c29638dbd35
Create Date: 2026-12-06 11:56:35.433042

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = '1d8e82c70863'
down_revision = '5c29638dbd35'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'url_scans',
        sa.Column('id', sa.String(length=36), nullable=False),
        sa.Column('user_id', sa.String(length=36), nullable=False),
        sa.Column('scheme', sa.String(length=16), nullable=False),
        sa.Column('host', sa.String(length=255), nullable=False),
        sa.Column('path', sa.String(length=512), nullable=False),
        sa.Column('path_truncated', sa.Boolean(), nullable=False),
        sa.Column('risk_level', sa.String(length=16), nullable=False),
        sa.Column('risk_score', sa.Integer(), nullable=False),
        sa.Column('signals', sa.JSON(), nullable=False),
        sa.Column('known_bad', sa.Boolean(), nullable=False),
        sa.Column('needs_review', sa.Boolean(), nullable=False),
        sa.Column(
            'limited_confidence',
            sa.Boolean(),
            server_default=sa.text('true'),
            nullable=False,
        ),
        sa.Column('query_ignored', sa.Boolean(), nullable=False),
        sa.Column('credentials_ignored', sa.Boolean(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "risk_level IN ('LOW', 'MEDIUM', 'HIGH')",
            name='ck_url_scans_risk_level',
        ),
        sa.CheckConstraint(
            'risk_score >= 0 AND risk_score <= 100',
            name='ck_url_scans_risk_score',
        ),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    with op.batch_alter_table('url_scans', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_url_scans_user_id'), ['user_id'], unique=False)
        batch_op.create_index(
            'ix_url_scans_user_created',
            ['user_id', 'created_at'],
            unique=False,
        )


def downgrade():
    with op.batch_alter_table('url_scans', schema=None) as batch_op:
        batch_op.drop_index('ix_url_scans_user_created')
        batch_op.drop_index(batch_op.f('ix_url_scans_user_id'))

    op.drop_table('url_scans')
