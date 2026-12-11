# v10 — E-mails de l'université et demandes de trajet

## 1. E-mails de l'université

L'inscription accepte maintenant **toute adresse de l'Université de Poitiers** : `@univ-poitiers.fr`,
`@etu.univ-poitiers.fr` et tout sous-domaine de `univ-poitiers.fr` (par exemple `@ensip.univ-poitiers.fr`).
Un sous-domaine ne peut être créé que par l'université : personne d'extérieur n'est admis.
Les adresses du type `@univ-poitiers.fr.autre.com` ou `@xuniv-poitiers.fr` restent refusées.

La règle est appliquée à deux endroits : le formulaire (`src/pages/Auth.jsx`) et la base
(déclencheur `enforce_univ_email`, dans la migration). La base fait foi.

⚠️ Si une autre adresse de l'université n'utilise pas ce domaine (autre nom de domaine), dites-le :
il faudra l'ajouter explicitement aux deux endroits. Je n'ai pas deviné de domaine supplémentaire.

## 2. Accepter ou refuser les passagers

Avant : le bouton « Rejoindre » ajoutait directement la personne au trajet.
Maintenant :

1. Le passager clique sur **« Demander à rejoindre ce trajet »**. Le conducteur reçoit une notification.
2. Le conducteur voit une carte **« Demandes en attente »** sur la page du trajet, avec le profil de chaque
   demandeur et deux boutons : **accepter** (la personne entre dans le trajet, une place est retirée,
   le chat devient accessible) ou **refuser**.
3. Le passager est prévenu de la réponse. Il peut **annuler sa demande** tant qu'elle est en attente.
   Une personne refusée ne peut pas redemander le même trajet.

Les adresses exactes et le point de rendez-vous restent cachés tant que la demande n'est pas acceptée.

## Mise en place (dans cet ordre)

1. **SQL** : Supabase → SQL Editor → coller `supabase_migration_v10.sql` → Run (rejouable sans risque).
2. **Publier le code** juste après : `git push` (Vercel redéploie).
   Entre les deux étapes, l'ancien bouton « Rejoindre » ne marche plus (`join_ride` n'est plus appelable
   depuis le navigateur) : il faut donc enchaîner vite.

Sans l'étape 1, le nouveau bouton échoue (fonction `request_ride` absente) : faites le SQL d'abord.

## Limites volontaires

- Les personnes déjà inscrites dans un trajet avant la migration restent passagers.
- Le conducteur ne peut pas retirer un passager déjà accepté depuis l'interface (la base l'autorise,
  l'écran ne le propose pas encore).
- « Mes trajets » n'affiche pas encore les demandes en attente : elles se voient sur la page du trajet
  et dans les notifications.
- Non testé sur la vraie base ni dans un navigateur : le lint et le build passent, c'est tout.
