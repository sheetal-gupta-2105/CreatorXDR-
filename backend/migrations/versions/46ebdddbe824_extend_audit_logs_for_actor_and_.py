
"""extend audit logs for actor and resource tracking

Revision ID: 46ebdddbe824
Revises: 228fcf071718
"""

from alembic import op
import sqlalchemy as sa


revision = "46ebdddbe824"
down_revision = "228fcf071718"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("admin_audit_logs") as batch_op:
        batch_op.add_column(
            sa.Column("actor_id", sa.String(36), nullable=True)
        )
        batch_op.add_column(
            sa.Column("actor_role", sa.String(20), nullable=True)
        )
        batch_op.add_column(
            sa.Column("resource_type", sa.String(50), nullable=True)
        )
        batch_op.add_column(
            sa.Column("resource_id", sa.String(36), nullable=True)
        )
        batch_op.add_column(
            sa.Column("metadata", sa.JSON(), nullable=True)
        )

        batch_op.alter_column(
            "admin_id",
            existing_type=sa.VARCHAR(length=36),
            nullable=True,
        )

        batch_op.create_index(
            "ix_admin_audit_logs_actor_id",
            ["actor_id"],
            unique=False,
        )
        batch_op.create_index(
            "ix_admin_audit_logs_actor_role",
            ["actor_role"],
            unique=False,
        )
        batch_op.create_index(
            "ix_admin_audit_logs_resource_id",
            ["resource_id"],
            unique=False,
        )
        batch_op.create_index(
            "ix_admin_audit_logs_resource_type",
            ["resource_type"],
            unique=False,
        )

        batch_op.create_foreign_key(
            "fk_admin_audit_logs_actor_id_users",
            "users",
            ["actor_id"],
            ["id"],
            ondelete="RESTRICT",
        )

    # Backfill historical administrator events.
    op.execute("""
        UPDATE admin_audit_logs
        SET
            actor_id = admin_id,
            actor_role = 'ADMIN'
        WHERE admin_id IS NOT NULL
    """)

    # These legacy events were never hashed.
    # Mark their format as v1 without inventing event hashes.
    op.execute("""
        UPDATE admin_audit_logs
        SET hash_version = 'creatorxdr-audit-v1'
        WHERE hash_version IS NULL
          AND event_hash IS NULL
    """)


def downgrade():
    with op.batch_alter_table("admin_audit_logs") as batch_op:
        batch_op.drop_constraint(
            "fk_admin_audit_logs_actor_id_users",
            type_="foreignkey",
        )

        batch_op.drop_index("ix_admin_audit_logs_resource_type")
        batch_op.drop_index("ix_admin_audit_logs_resource_id")
        batch_op.drop_index("ix_admin_audit_logs_actor_role")
        batch_op.drop_index("ix_admin_audit_logs_actor_id")

        batch_op.alter_column(
            "admin_id",
            existing_type=sa.VARCHAR(length=36),
            nullable=False,
        )

        batch_op.drop_column("metadata")
        batch_op.drop_column("resource_id")
        batch_op.drop_column("resource_type")
        batch_op.drop_column("actor_role")
        batch_op.drop_column("actor_id")
