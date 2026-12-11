import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Check, Users, Clock, MapPin, Send, LogOut, Flag, Leaf, Lock, Repeat, X } from 'lucide-react'
import AttendancePanel from '../components/AttendancePanel'
import DriverTag from '../components/DriverTag'
import OfflineNotice from '../components/OfflineNotice'
import RatingPanel from '../components/RatingPanel'
import { ReliabilityBadge } from '../components/ReliabilityBadge'
import RidesMap from '../components/RidesMap'
import { formatDistance, hasRoute } from '../lib/geo'
import { DEFAULT_VEHICLE, VEHICLES, formatKg, tripSavings } from '../lib/co2'
import {
  useAnswerRideRequest,
  useCancelRide,
  useCancelRideRequest,
  useCancelSeries,
  useLeaveRide,
  useMarkRideNotificationsRead,
  useMessages,
  useProfile,
  useProfiles,
  useReservations,
  useRequestRide,
  useRide,
  useRidePassengers,
  useRideRequests,
  useSendMessage,
} from '../lib/queries'

const dateFormat = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
})

const timeFormat = new Intl.DateTimeFormat('fr-FR', {
  hour: '2-digit',
  minute: '2-digit',
})

const NO_REQUESTS = [] // référence stable (évite de recalculer les useMemo)
const CONFIRM_WINDOW_MS = 7 * 24 * 3600 * 1000 // identique à la limite côté SQL

export default function RideDetails({ session }) {
  const { id } = useParams()
  const navigate = useNavigate()
  const userId = session.user.id
  const bottomRef = useRef(null)

  const rideQuery = useRide(id)
  const reservationsQuery = useReservations(id)
  const ride = rideQuery.data
  const reservations = reservationsQuery.data ?? []

  const isDriver = ride?.driver_id === userId
  const myReservation = reservations.find((r) => r.user_id === userId)
  const isMember = Boolean(isDriver || myReservation)

  const messagesQuery = useMessages(id, isMember)
  const messages = messagesQuery.data ?? []
  const driverQuery = useProfile(ride?.driver_id)
  const driverProfile = driverQuery.data

  // Qui est dans le trajet : visible par le conducteur et les passagers uniquement
  const passengersQuery = useRidePassengers(id, isMember)
  const passengerIds = useMemo(
    () => (passengersQuery.data ?? []).map((p) => p.user_id),
    [passengersQuery.data],
  )
  const passengerProfiles = useProfiles(passengerIds)
  const passengerById = useMemo(
    () => new Map((passengerProfiles.data ?? []).map((p) => [p.id, p])),
    [passengerProfiles.data],
  )

  // Demandes pour rejoindre : le conducteur voit toutes celles de son trajet, un passager la sienne
  const requestsQuery = useRideRequests(id, Boolean(ride) && !myReservation)
  const requests = requestsQuery.data ?? NO_REQUESTS
  const myRequest = isDriver ? null : requests.find((r) => r.user_id === userId)
  const pendingRequests = useMemo(
    () => (isDriver ? requests.filter((r) => r.status === 'pending') : []),
    [isDriver, requests],
  )
  const requesterProfiles = useProfiles(useMemo(() => pendingRequests.map((r) => r.user_id), [pendingRequests]))
  const requesterById = useMemo(
    () => new Map((requesterProfiles.data ?? []).map((p) => [p.id, p])),
    [requesterProfiles.data],
  )

  // Ouvrir un trajet marque ses notifications (messages, passagers) comme lues
  const { mutate: markRideRead } = useMarkRideNotificationsRead(id)

  const requestRide = useRequestRide()
  const cancelRequest = useCancelRideRequest()
  const answerRequest = useAnswerRideRequest(id)
  const leaveRide = useLeaveRide()
  const cancelRide = useCancelRide()
  const cancelSeries = useCancelSeries()
  const sendMessage = useSendMessage(id)

  const [draft, setDraft] = useState('')

  // Défilement automatique du chat
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'nearest' })
  }, [messages.length])

  useEffect(() => {
    if (isMember) markRideRead()
  }, [isMember, messages.length, passengerIds.length, markRideRead])

  const busy =
    requestRide.isPending ||
    cancelRequest.isPending ||
    answerRequest.isPending ||
    leaveRide.isPending ||
    cancelRide.isPending ||
    cancelSeries.isPending
  const actionError =
    requestRide.error ??
    cancelRequest.error ??
    answerRequest.error ??
    leaveRide.error ??
    cancelRide.error ??
    cancelSeries.error ??
    sendMessage.error ??
    rideQuery.error ??
    null

  async function handleCancelRide() {
    await cancelRide.mutateAsync(id)
    navigate('/mes-trajets', { replace: true })
  }

  async function handleCancelSeries() {
    if (!window.confirm('Annuler tous les trajets à venir de cette série ?')) return
    await cancelSeries.mutateAsync(id)
    navigate('/mes-trajets', { replace: true })
  }

  function handleSend(e) {
    e.preventDefault()
    const text = draft.trim()
    if (!text) return
    setDraft('')
    sendMessage.mutate({ userId, text }, { onError: () => setDraft(text) })
  }

  function authorLabel(message) {
    if (message.user_id === userId) return 'Vous'
    if (message.user_id === ride?.driver_id) return driverProfile?.full_name?.trim() || 'Conducteur'
    return passengerById.get(message.user_id)?.full_name?.trim() || `Passager ${message.user_id.slice(0, 4)}`
  }

  if (rideQuery.isPending) {
    return <p className="text-pine-700 p-8 text-sm">Chargement du trajet…</p>
  }

  if (!ride) {
    return (
      <main className="mx-auto w-full max-w-md px-4 pt-6 pb-28">
        <button onClick={() => navigate('/trajets')} className="text-pine-700 mb-6 flex items-center gap-2 text-sm">
          <ArrowLeft size={18} /> Retour
        </button>
        <OfflineNotice />
        <p className="border-pine-100 text-pine-700 rounded-2xl border border-dashed p-6 text-center text-sm">
          Ce trajet n'existe plus ou a été annulé.
        </p>
      </main>
    )
  }

  const departure = new Date(ride.time)
  const isPast = departure < new Date()
  const canConfirm = isMember && isPast && new Date().getTime() - departure.getTime() < CONFIRM_WINDOW_MS

  // Estimation du CO₂ économisé par personne (véhicule moyen « essence » par défaut)
  const factor = VEHICLES.find((v) => v.id === DEFAULT_VEHICLE).factor
  const passengersForEstimate = reservations.length + (isMember ? 0 : 1)
  const ecoSaving =
    ride.distance_m && passengersForEstimate > 0
      ? tripSavings({
          distanceKm: ride.distance_m / 1000,
          factor,
          passengers: passengersForEstimate,
        }).savedPerPerson
      : null

  return (
    <main className="mx-auto w-full max-w-md px-4 pt-6 pb-28">
      <button
        onClick={() => navigate(-1)}
        className="text-pine-700 mb-5 flex items-center gap-2 text-sm"
      >
        <ArrowLeft size={18} /> Retour
      </button>

      <OfflineNotice />

      <section className="border-pine-100 rounded-2xl border bg-white p-5">
        <h1 className="text-xl leading-snug font-semibold">
          {ride.origin} → {ride.destination}
        </h1>

        <ul className="text-pine-700 mt-4 space-y-2 text-sm">
          <li className="flex items-center gap-2">
            <Clock size={16} className="text-pine-500" />
            {dateFormat.format(departure)}
          </li>
          <li className="flex items-start gap-2">
            <MapPin size={16} className="text-pine-500 mt-0.5 shrink-0" />
            <span>
              Départ : {ride.origin_address ?? ride.origin}
              {ride.destination_address && (
                <>
                  <br />
                  Arrivée : {ride.destination_address}
                </>
              )}
            </span>
          </li>
          <li className="flex items-center gap-2">
            <Users size={16} className="text-pine-500" />
            {ride.seats} place{ride.seats > 1 ? 's' : ''} restante
            {ride.seats > 1 ? 's' : ''}
            {isDriver && ` · ${reservations.length} passager${reservations.length > 1 ? 's' : ''}`}
          </li>
          {!isMember && !isPast && (
            <li className="flex items-start gap-2">
              <Lock size={16} className="text-pine-500 mt-0.5 shrink-0" />
              Adresses exactes et point de rendez-vous communiqués une fois votre demande acceptée.
            </li>
          )}
          {ride.meeting_label && (
            <li className="flex items-start gap-2">
              <Flag size={16} className="text-pine-500 mt-0.5 shrink-0" />
              Rendez-vous : {ride.meeting_label}
            </li>
          )}
          {ride.recurrence_group_id && (
            <li className="flex items-center gap-2">
              <Repeat size={16} className="text-pine-500" />
              Trajet hebdomadaire
            </li>
          )}
          {ecoSaving && (
            <li className="flex items-start gap-2">
              <Leaf size={16} className="text-pine-500 mt-0.5 shrink-0" />
              <span>
                {formatDistance(ride.distance_m)} · ≈ {formatKg(ecoSaving)} de CO₂ économisés
                {isMember ? ' par personne' : ' si vous rejoignez ce trajet'}
              </span>
            </li>
          )}
        </ul>

        {hasRoute(ride) && (
          <div className="mt-4 overflow-hidden rounded-2xl">
            <RidesMap rides={[ride]} selectedId={ride.id} height={220} />
          </div>
        )}

        <div className="mt-4 space-y-2">
          <p className="text-pine-500 text-xs">
            {isDriver ? 'Vous êtes le conducteur' : 'Conducteur'}
          </p>
          <DriverTag profile={driverProfile} id={ride.driver_id} isMe={isDriver} />
          {driverQuery.isSuccess && (
            <ReliabilityBadge
              score={driverProfile?.reliability_score ?? 100}
              totalRides={driverProfile?.total_scheduled_rides ?? 0}
            />
          )}
        </div>

        <div className="mt-5 space-y-3">
          {isPast ? (
            <p className="bg-pine-100 rounded-xl px-4 py-3 text-sm">Ce trajet est terminé.</p>
          ) : isDriver ? (
            <>
              <button
                onClick={handleCancelRide}
                disabled={busy}
                className="border-pine-100 w-full rounded-xl border py-3.5 font-medium disabled:opacity-50"
              >
                {cancelRide.isPending ? 'Annulation…' : 'Annuler ce trajet'}
              </button>
              {ride.recurrence_group_id && (
                <button
                  onClick={handleCancelSeries}
                  disabled={busy}
                  className="w-full rounded-xl border border-red-200 py-3.5 font-medium text-red-800 disabled:opacity-50"
                >
                  {cancelSeries.isPending ? 'Annulation…' : 'Annuler toute la série à venir'}
                </button>
              )}
            </>
          ) : myReservation ? (
            <button
              onClick={() => leaveRide.mutate(id)}
              disabled={busy}
              className="border-pine-100 flex w-full items-center justify-center gap-2 rounded-xl border py-3.5 font-medium disabled:opacity-50"
            >
              <LogOut size={18} />
              {leaveRide.isPending ? 'Annulation…' : 'Quitter ce trajet'}
            </button>
          ) : myRequest?.status === 'pending' ? (
            <>
              <p className="bg-pine-100 rounded-xl px-4 py-3 text-sm">
                Demande envoyée : le conducteur doit l’accepter. Vous serez prévenu de sa réponse.
              </p>
              <button
                onClick={() => cancelRequest.mutate(id)}
                disabled={busy}
                className="border-pine-100 w-full rounded-xl border py-3.5 font-medium disabled:opacity-50"
              >
                {cancelRequest.isPending ? 'Annulation…' : 'Annuler ma demande'}
              </button>
            </>
          ) : myRequest?.status === 'refused' ? (
            <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">
              Le conducteur a refusé votre demande pour ce trajet.
            </p>
          ) : (
            <button
              onClick={() => requestRide.mutate(id)}
              disabled={busy || ride.seats < 1}
              className="bg-pine-900 w-full rounded-xl py-3.5 font-medium text-white disabled:opacity-50"
            >
              {ride.seats < 1
                ? 'Complet'
                : requestRide.isPending
                  ? 'Envoi…'
                  : 'Demander à rejoindre ce trajet'}
            </button>
          )}
        </div>
      </section>

      {actionError && (
        <p className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">
          {actionError.message}
        </p>
      )}

      {canConfirm && <AttendancePanel ride={ride} isDriver={isDriver} reservations={reservations} />}
      {canConfirm && <RatingPanel ride={ride} isDriver={isDriver} reservations={reservations} />}

      {isDriver && !isPast && pendingRequests.length > 0 && (
        <section className="border-pine-500 mt-6 rounded-2xl border bg-white p-5">
          <h2 className="mb-3 font-medium">
            Demandes en attente <span className="text-pine-500">({pendingRequests.length})</span>
          </h2>
          <ul className="space-y-3">
            {pendingRequests.map((request) => (
              <li key={request.id} className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <DriverTag
                    profile={requesterById.get(request.user_id)}
                    id={request.user_id}
                    fallback="Passager"
                  />
                </div>
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    onClick={() => answerRequest.mutate({ requestId: request.id, accept: false })}
                    disabled={busy}
                    aria-label="Refuser la demande"
                    className="rounded-xl border border-red-200 px-3 py-2 text-red-800 disabled:opacity-50"
                  >
                    <X size={18} />
                  </button>
                  <button
                    type="button"
                    onClick={() => answerRequest.mutate({ requestId: request.id, accept: true })}
                    disabled={busy || ride.seats < 1}
                    aria-label="Accepter la demande"
                    className="bg-pine-900 rounded-xl px-3 py-2 text-white disabled:opacity-50"
                  >
                    <Check size={18} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {ride.seats < 1 && (
            <p className="text-pine-700 mt-3 text-xs">Le trajet est complet : vous ne pouvez plus accepter de demande.</p>
          )}
        </section>
      )}

      {isMember && (
        <section className="border-pine-100 mt-6 rounded-2xl border bg-white p-5">
          <h2 className="mb-3 font-medium">
            Passagers{' '}
            <span className="text-pine-500">({passengersQuery.isSuccess ? passengerIds.length : '…'})</span>
          </h2>
          {passengersQuery.isSuccess && passengerIds.length === 0 ? (
            <p className="text-pine-700 text-sm">
              {isDriver ? 'Personne n’a encore rejoint ce trajet.' : 'Vous êtes le premier passager.'}
            </p>
          ) : (
            <ul className="space-y-2.5">
              {passengerIds.map((pid) => (
                <li key={pid}>
                  <DriverTag
                    profile={passengerById.get(pid)}
                    id={pid}
                    isMe={pid === userId}
                    fallback="Passager"
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="mt-6">
        <h2 className="mb-3 font-medium">Discussion</h2>

        {!isMember ? (
          <p className="border-pine-100 text-pine-700 rounded-2xl border border-dashed p-6 text-center text-sm">
            Une fois votre demande acceptée, vous pourrez discuter avec le conducteur et les passagers.
          </p>
        ) : (
          <>
            <div className="border-pine-100 max-h-80 space-y-3 overflow-y-auto rounded-2xl border bg-white p-4">
              {messages.length === 0 && (
                <p className="text-pine-700 text-center text-sm">
                  Aucun message. Lancez la conversation : point de rendez-vous, bagages, partage des frais.
                </p>
              )}

              {messages.map((message) => {
                const mine = message.user_id === userId
                return (
                  <div key={message.id} className={mine ? 'text-right' : 'text-left'}>
                    <p className="text-pine-500 mb-1 text-[11px]">
                      {authorLabel(message)} · {timeFormat.format(new Date(message.timestamp))}
                    </p>
                    <p
                      className={`inline-block max-w-[85%] rounded-2xl px-3.5 py-2 text-left text-sm ${
                        mine ? 'bg-pine-900 text-white' : 'bg-pine-100 text-pine-900'
                      }`}
                    >
                      {message.text}
                    </p>
                  </div>
                )
              })}
              <div ref={bottomRef} />
            </div>

            <form onSubmit={handleSend} className="mt-3 flex gap-2">
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={1000}
                placeholder="Votre message"
                className="border-pine-100 focus:border-pine-500 w-full rounded-xl border bg-white px-4 py-3 outline-none"
              />
              <button
                type="submit"
                disabled={!draft.trim()}
                aria-label="Envoyer le message"
                className="bg-pine-900 shrink-0 rounded-xl px-4 text-white disabled:opacity-40"
              >
                <Send size={18} />
              </button>
            </form>
          </>
        )}
      </section>
    </main>
  )
}
