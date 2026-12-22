import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    alter table audit_log add column chain_position bigint,
      add column previous_hash text, add column entry_hash text;

    create function audit_entry_hash(event audit_log) returns text
    language sql immutable as $$
      select encode(sha256(convert_to(jsonb_build_array(
        event.chain_position, event.seq, extract(epoch from event.created_at),
        event.actor_id, event.action, event.resource_type, event.resource_id,
        event.metadata, event.request_id, event.previous_hash
      )::text, 'UTF8')), 'hex');
    $$;

    do $$
    declare
      event audit_log;
      position bigint := 0;
      head text := repeat('0', 64);
    begin
      for event in select * from audit_log order by seq loop
        position := position + 1;
        event.chain_position := position;
        event.previous_hash := head;
        head := audit_entry_hash(event);
        update audit_log set chain_position = position, previous_hash = event.previous_hash,
          entry_hash = head where seq = event.seq;
      end loop;
    end;
    $$;

    alter table audit_log alter column chain_position set not null,
      alter column previous_hash set not null, alter column entry_hash set not null;
    create unique index audit_log_chain_position_idx on audit_log (chain_position);

    create function append_audit_chain() returns trigger language plpgsql as $$
    declare
      head audit_log;
    begin
      perform pg_advisory_xact_lock(85007);
      select * into head from audit_log order by chain_position desc limit 1;
      new.chain_position := coalesce(head.chain_position, 0) + 1;
      new.previous_hash := coalesce(head.entry_hash, repeat('0', 64));
      new.entry_hash := audit_entry_hash(new);
      return new;
    end;
    $$;

    create trigger audit_append_chain before insert on audit_log
      for each row execute function append_audit_chain();

    create function refuse_audit_change() returns trigger language plpgsql as $$
    begin
      raise exception 'Audit records are append-only' using errcode = '42501';
    end;
    $$;

    create trigger audit_append_only before update or delete on audit_log
      for each statement execute function refuse_audit_change();
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    drop trigger audit_append_only on audit_log;
    drop trigger audit_append_chain on audit_log;
    drop function refuse_audit_change();
    drop function append_audit_chain();
    drop function audit_entry_hash(audit_log);
    alter table audit_log drop column chain_position, drop column previous_hash, drop column entry_hash;
  `.execute(db);
}
