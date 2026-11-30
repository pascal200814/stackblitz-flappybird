create policy "authenticated players can receive race messages"
on realtime.messages
for select
to authenticated
using (
  extension in ('broadcast', 'presence')
  and (select realtime.topic()) ~ '^flappy-race:[0-9a-f]{32}$'
);

create policy "authenticated players can send race messages"
on realtime.messages
for insert
to authenticated
with check (
  extension in ('broadcast', 'presence')
  and (select realtime.topic()) ~ '^flappy-race:[0-9a-f]{32}$'
);