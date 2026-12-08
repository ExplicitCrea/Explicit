# Extension Chrome — Atelier

Suivi en un clic : avancement des productions, tâches attribuées et échéances des 7 prochains jours. Lecture seule.

## Installer (mode développeur)
1. Chrome → `chrome://extensions` → activer **Mode développeur**.
2. **Charger l’extension non empaquetée** → choisir ce dossier `atelier-extension`.
3. Épingler l’icône « A » dans la barre Chrome.

## Relier à Atelier
1. Dans Atelier : **Ton compte → Mon compte → Extension Chrome → Créer une clé**.
2. Copier la clé (affichée une seule fois) et la coller dans l’extension.
3. Adresse par défaut : `https://atelier.explicitcrea.com/atelier` (modifiable dans les réglages de l’extension).

## Sécurité
- La clé ne lit qu’un résumé : titres, dates, avancement. Pas de budgets, factures, notes, briefs ni fichiers.
- Elle est stockée hachée côté serveur, révocable dans Atelier, et cesse de fonctionner si le membre quitte l’agence.
- L’extension n’utilise pas la session de connexion du site et n’envoie aucun cookie.
- Le badge affiche le nombre d’échéances en retard, du jour ou du lendemain (rouge s’il y a un retard). Actualisation toutes les 30 min.
