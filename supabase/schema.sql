create table tickets (
  id uuid primary key default gen_random_uuid(),
  author uuid not null default auth.uid(),
  title text not null check (char_length(title) between 3 and 120),
  line jsonb not null check (jsonb_typeof(line) = 'array'),
  media text[] not null check (cardinality(media) between 1 and 3),
  ends_on date not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  yes_count int not null default 0,
  no_count int not null default 0,
  created_at timestamptz not null default now()
);
create table votes (
  ticket_id uuid references tickets on delete cascade,
  user_id uuid default auth.uid(),
  agree boolean not null,
  primary key (ticket_id, user_id)
);
alter table tickets enable row level security;
alter table votes enable row level security;

create policy "read" on tickets for select using (status <> 'rejected');
create policy "create" on tickets for insert to authenticated
  with check (author = auth.uid() and status = 'pending' and yes_count = 0 and no_count = 0);
create policy "own read" on votes for select to authenticated using (user_id = auth.uid());
create policy "vote" on votes for insert to authenticated with check (
  user_id = auth.uid() and exists (select 1 from tickets t
    where t.id = ticket_id and t.status = 'pending' and t.author <> auth.uid()));
create policy "revote" on votes for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- подсчёт голосов и автоподтверждение: минимум 5 голосов и 90% «за»
create function count_votes() returns trigger language plpgsql security definer set search_path = public as $$
declare y int; n int;
begin
  perform 1 from tickets where id = new.ticket_id for update;
  select count(*) filter (where agree), count(*) filter (where not agree)
    into y, n from votes where ticket_id = new.ticket_id;
  update tickets set yes_count = y, no_count = n,
    status = case when status = 'pending' and y + n >= 5 and y * 10 >= (y + n) * 9
             then 'approved' else status end
    where id = new.ticket_id;
  return new;
end $$;
create trigger on_vote after insert or update on votes for each row execute function count_votes();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('proofs', 'proofs', true, 20971520, array['image/jpeg','image/png','image/webp','video/mp4','video/quicktime','video/webm']);
create policy "upload proofs" on storage.objects for insert to authenticated
  with check (bucket_id = 'proofs' and (storage.foldername(name))[1] = auth.uid()::text);
