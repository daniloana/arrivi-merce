-- Registro degli arrivi merce: una riga per ogni prodotto/lotto arrivato.
-- Lista condivisa: tutti gli utenti dell'app (che devono aver fatto l'accesso)
-- vedono e modificano le stesse righe.

create table public.arrivi (
  id                 uuid primary key default gen_random_uuid(),
  data_arrivo        date not null default (now() at time zone 'Europe/Rome')::date,
  prodotto           text not null default '',
  lotto              text,
  lotto_alternativo  text,           -- secondo lotto sull'etichetta, o lotto del codice se diverso
  scadenza           date,
  scadenza_testo     text,           -- la data come è stampata ("fine 02/2028")
  colli              integer check (colli is null or colli >= 0),
  peso_kg            numeric(10, 3),
  confezione         text,
  fornitore          text,
  gtin               text,
  note               text,
  letto_da           text not null default 'manuale'
                     check (letto_da in ('gs1_telefono', 'gs1', 'codice_semplice', 'testo', 'manuale')),
  affidabilita       text check (affidabilita in ('alta', 'media', 'bassa')),
  problemi           text[] not null default '{}',
  foto_path          text,           -- percorso della foto nel bucket "etichette"
  inserito_da        uuid default auth.uid() references auth.users (id) on delete set null,
  inserito_da_nome   text,
  creato_il          timestamptz not null default now(),
  modificato_il      timestamptz not null default now()
);

create index arrivi_data_idx on public.arrivi (data_arrivo desc, creato_il);
create index arrivi_lotto_idx on public.arrivi (lower(lotto));

create function public.aggiorna_modificato_il() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.modificato_il := now();
  return new;
end $$;

create trigger arrivi_modificato_il before update on public.arrivi
for each row execute function public.aggiorna_modificato_il();

alter table public.arrivi enable row level security;

create policy "arrivi: lettura" on public.arrivi for select to authenticated using (true);
create policy "arrivi: inserimento" on public.arrivi for insert to authenticated with check (true);
create policy "arrivi: modifica" on public.arrivi for update to authenticated using (true) with check (true);
create policy "arrivi: cancellazione" on public.arrivi for delete to authenticated using (true);

-- Quante righe per giorno in un periodo (per il calendario).
create function public.giorni_con_arrivi(dal date, al date)
returns table (giorno date, righe integer)
language sql stable security invoker set search_path = '' as $$
  select data_arrivo, count(*)::integer
  from public.arrivi
  where data_arrivo between dal and al
  group by data_arrivo
  order by data_arrivo;
$$;

-- Ricerca per prodotto, lotto o fornitore (per i controlli: "quando è arrivato?").
create function public.cerca_arrivi(testo text)
returns setof public.arrivi
language sql stable security invoker set search_path = '' as $$
  with q as (
    select '%' || replace(replace(replace(trim(testo), '\', '\\'), '%', '\%'), '_', '\_') || '%' as filtro
  )
  select a.*
  from public.arrivi a, q
  where length(trim(testo)) >= 2
    and (a.prodotto ilike q.filtro
      or a.lotto ilike q.filtro
      or a.lotto_alternativo ilike q.filtro
      or a.fornitore ilike q.filtro)
  order by a.data_arrivo desc, a.creato_il desc
  limit 200;
$$;

-- Permessi espliciti: solo gli utenti che hanno fatto l'accesso (le policy sopra fanno il resto).
revoke all on public.arrivi from anon;
grant select, insert, update, delete on public.arrivi to authenticated;
revoke execute on function public.giorni_con_arrivi(date, date) from public, anon;
revoke execute on function public.cerca_arrivi(text) from public, anon;
grant execute on function public.giorni_con_arrivi(date, date) to authenticated;
grant execute on function public.cerca_arrivi(text) to authenticated;

-- Foto delle etichette: bucket privato, visibile solo a chi ha fatto l'accesso.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('etichette', 'etichette', false, 2097152, array['image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy "etichette: lettura" on storage.objects
  for select to authenticated using (bucket_id = 'etichette');
create policy "etichette: caricamento" on storage.objects
  for insert to authenticated with check (bucket_id = 'etichette');
create policy "etichette: cancellazione" on storage.objects
  for delete to authenticated using (bucket_id = 'etichette');
