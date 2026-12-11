-- ============================================================
-- Campus en Mouvement — migration v10 : demandes de trajet + e-mails de l'université
-- À exécuter UNE fois dans Supabase → SQL Editor, APRÈS les v3 à v9 (rejouable sans risque).
-- ⚠️ Publiez le code de l'application (v10) juste après : l'ancien bouton « Rejoindre » ne
--    fonctionne plus (join_ride n'est plus appelable depuis le navigateur).
--
--  1. E-mails : toutes les adresses de l'Université de Poitiers sont acceptées à l'inscription
--     (@univ-poitiers.fr, @etu.univ-poitiers.fr et tout sous-domaine de univ-poitiers.fr).
--  2. Demandes : un passager envoie une DEMANDE ; le conducteur l'accepte (le passager entre dans
--     le trajet et prend une place) ou la refuse. Seul le conducteur peut ajouter un passager.
-- ============================================================


-- ============================================================
-- 1. E-MAILS DE L'UNIVERSITÉ
--    Un sous-domaine de univ-poitiers.fr ne peut être créé que par l'université elle-même :
--    accepter « *.univ-poitiers.fr » ne laisse donc entrer personne d'extérieur.
--    ⚠️ Dans Authentication > Providers > Email, « Confirm email » doit rester activé.
-- ============================================================
create or replace function public.enforce_univ_email()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Mise à jour qui ne touche pas à l'adresse : on laisse passer
  if tg_op = 'UPDATE' and new.email is not distinct from old.email then
    return new;
  end if;

  if new.email is null
     or lower(btrim(new.email)) !~ '^[^@\s]+@([a-z0-9-]+\.)*univ-poitiers\.fr$' then
    raise exception 'Inscription réservée aux adresses de l''Université de Poitiers (@univ-poitiers.fr, @etu.univ-poitiers.fr)'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_univ_email on auth.users;
create trigger enforce_univ_email
  before insert or update of email on auth.users
  for each row execute function public.enforce_univ_email();


-- ============================================================
-- 2. DEMANDES DE TRAJET
-- ============================================================

-- Nouveaux types de notifications
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (
  kind in (
    'message', 'passenger_joined', 'passenger_left', 'ride_cancelled', 'test',
    'request_received', 'request_accepted', 'request_refused'
  )
);

-- Une demande en attente, ou refusée (une demande acceptée devient une réservation et disparaît d'ici)
create table if not exists public.ride_requests (
  id         uuid primary key default gen_random_uuid(),
  ride_id    uuid not null references public.rides (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  status     text not null default 'pending' check (status in ('pending', 'refused')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  unique (ride_id, user_id)
);

create index if not exists ride_requests_ride_idx on public.ride_requests (ride_id, status);
create index if not exists ride_requests_user_idx on public.ride_requests (user_id);

alter table public.ride_requests enable row level security;

-- Lecture : ses propres demandes, et celles des trajets qu'on conduit. Aucune écriture directe.
drop policy if exists ride_requests_select on public.ride_requests;
create policy ride_requests_select on public.ride_requests
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.rides r
      where r.id = ride_requests.ride_id and r.driver_id = auth.uid()
    )
  );

revoke all on public.ride_requests from anon, authenticated;
grant select on public.ride_requests to authenticated;

-- Temps réel : la liste des demandes se met à jour sans recharger la page
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'ride_requests'
     ) then
    alter publication supabase_realtime add table public.ride_requests;
  end if;
end $$;

-- Plus de réservation créée directement par le navigateur : tout passe par la demande
drop policy if exists "reservations_insert_own" on public.reservations;
revoke insert on public.reservations from anon, authenticated;
revoke execute on function public.join_ride(uuid) from public, anon, authenticated;


-- Le passager demande à rejoindre
create or replace function public.request_ride(p_ride_id uuid)
returns public.ride_requests
language plpgsql security definer set search_path = public as $$
declare
  v_ride public.rides;
  v_req  public.ride_requests;
begin
  if auth.uid() is null then
    raise exception 'Authentification requise';
  end if;

  select * into v_ride from public.rides where id = p_ride_id for update;

  if not found then
    raise exception 'Trajet introuvable';
  end if;
  if v_ride.driver_id = auth.uid() then
    raise exception 'Vous conduisez déjà ce trajet';
  end if;
  if v_ride.time < now() then
    raise exception 'Ce trajet est déjà passé';
  end if;
  if exists (select 1 from public.reservations where ride_id = p_ride_id and user_id = auth.uid()) then
    raise exception 'Vous avez déjà rejoint ce trajet';
  end if;

  select * into v_req from public.ride_requests where ride_id = p_ride_id and user_id = auth.uid();
  if found then
    if v_req.status = 'refused' then
      raise exception 'Le conducteur a refusé votre demande pour ce trajet';
    end if;
    return v_req; -- déjà en attente
  end if;

  if v_ride.seats < 1 then
    raise exception 'Plus de place disponible';
  end if;

  insert into public.ride_requests (ride_id, user_id)
  values (p_ride_id, auth.uid())
  returning * into v_req;

  perform public.notify(
    v_ride.driver_id, 'request_received',
    'Nouvelle demande',
    public.display_name(auth.uid(), 'Quelqu''un') || ' souhaite rejoindre ' || v_ride.origin || ' → ' || v_ride.destination,
    '/trajets/' || v_ride.id,
    'ride-' || v_ride.id || '-requests'
  );

  return v_req;
end;
$$;


-- Le passager retire sa demande en attente
create or replace function public.cancel_ride_request(p_ride_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_deleted int;
begin
  if auth.uid() is null then
    raise exception 'Authentification requise';
  end if;

  delete from public.ride_requests
   where ride_id = p_ride_id and user_id = auth.uid() and status = 'pending';
  get diagnostics v_deleted = row_count;

  if v_deleted = 0 then
    raise exception 'Aucune demande à annuler';
  end if;
end;
$$;


-- Le conducteur accepte (p_accept = true) ou refuse (false)
create or replace function public.answer_ride_request(p_request_id uuid, p_accept boolean)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_req  public.ride_requests;
  v_ride public.rides;
begin
  if auth.uid() is null then
    raise exception 'Authentification requise';
  end if;

  select * into v_req from public.ride_requests where id = p_request_id for update;
  if not found then
    raise exception 'Demande introuvable';
  end if;

  select * into v_ride from public.rides where id = v_req.ride_id for update;
  if not found then
    raise exception 'Trajet introuvable';
  end if;
  if v_ride.driver_id <> auth.uid() then
    raise exception 'Seul le conducteur peut répondre à une demande';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'Cette demande a déjà reçu une réponse';
  end if;
  if v_ride.time < now() then
    raise exception 'Ce trajet est déjà passé';
  end if;

  if p_accept then
    if v_ride.seats < 1 then
      raise exception 'Plus de place disponible';
    end if;

    -- Le déclencheur reservation_take_seat retire la place
    insert into public.reservations (ride_id, user_id) values (v_req.ride_id, v_req.user_id);
    delete from public.ride_requests where id = v_req.id;

    perform public.notify(
      v_req.user_id, 'request_accepted',
      'Demande acceptée',
      'Vous pouvez rejoindre ' || v_ride.origin || ' → ' || v_ride.destination,
      '/trajets/' || v_ride.id,
      'ride-' || v_ride.id || '-answer'
    );
  else
    update public.ride_requests set status = 'refused', decided_at = now() where id = v_req.id;

    perform public.notify(
      v_req.user_id, 'request_refused',
      'Demande refusée',
      'Votre demande pour ' || v_ride.origin || ' → ' || v_ride.destination || ' a été refusée',
      '/trajets/' || v_ride.id,
      'ride-' || v_ride.id || '-answer'
    );
  end if;
end;
$$;

revoke execute on function public.request_ride(uuid)               from public, anon;
revoke execute on function public.cancel_ride_request(uuid)        from public, anon;
revoke execute on function public.answer_ride_request(uuid, boolean) from public, anon;
grant  execute on function public.request_ride(uuid)               to authenticated;
grant  execute on function public.cancel_ride_request(uuid)        to authenticated;
grant  execute on function public.answer_ride_request(uuid, boolean) to authenticated;


-- Le conducteur n'a pas besoin d'être prévenu qu'un passager « a rejoint » quand c'est lui qui vient
-- d'accepter la demande (il a déjà vu la demande) : on ne notifie que les autres cas.
create or replace function public.trg_notify_passenger_joined() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_ride public.rides;
begin
  select * into v_ride from public.rides where id = new.ride_id;
  if not found or v_ride.driver_id = auth.uid() then
    return new;
  end if;

  perform public.notify(
    v_ride.driver_id, 'passenger_joined',
    'Nouveau passager',
    public.display_name(new.user_id, 'Un passager') || ' a rejoint ' || v_ride.origin || ' → ' || v_ride.destination,
    '/trajets/' || v_ride.id,
    'ride-' || v_ride.id || '-passengers'
  );
  return new;
end;
$$;
