import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    alter table aml_rule_versions
      add column base_version integer,
      add constraint aml_rule_versions_base_older
        check (base_version is null or (base_version > 0 and base_version < version)),
      add constraint aml_rule_versions_base_fk
        foreign key (rule_id, base_version) references aml_rule_versions (rule_id, version);

    create function preserve_rule_version() returns trigger language plpgsql as $$
    begin
      if row(new.id, new.rule_id, new.version, new.base_version, new.params, new.points,
             new.floor, new.policy, new.enabled, new.author_id, new.created_at)
         is distinct from
         row(old.id, old.rule_id, old.version, old.base_version, old.params, old.points,
             old.floor, old.policy, old.enabled, old.author_id, old.created_at) then
        raise exception 'Rule version definition is immutable' using errcode = '23514';
      end if;

      if (new.status = old.status and new.approver_id is not distinct from old.approver_id)
        or (old.status = 'DRAFT' and new.status = 'PENDING_APPROVAL' and new.approver_id is null)
        or (old.status = 'PENDING_APPROVAL' and new.status in ('ACTIVE', 'REJECTED')
            and new.approver_id is not null and new.approver_id is distinct from new.author_id)
        or (old.status = 'ACTIVE' and new.status = 'RETIRED'
            and new.approver_id is not distinct from old.approver_id) then
        return new;
      end if;
      raise exception 'Invalid rule version transition' using errcode = '23514';
    end;
    $$;

    create trigger aml_rule_versions_immutable
      before update on aml_rule_versions
      for each row execute function preserve_rule_version();
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    drop trigger aml_rule_versions_immutable on aml_rule_versions;
    drop function preserve_rule_version();
    alter table aml_rule_versions drop column base_version;
  `.execute(db);
}
