# PasDeNouvelles

**Une extension de navigateur qui suit tes candidatures : elle enregistre l'offre en un clic, te dit qui relancer et quand, et repère les offres douteuses.**

Gratuite, sans compte, sans serveur. Tes données restent dans ton navigateur.

*English summary: [below](#in-english).*

![Page « À relancer » : trois candidatures, le nombre de jours d'attente et un bouton pour préparer la relance](docs/images/relances.png)

## Le problème

Quand on cherche une alternance ou un emploi, on envoie des dizaines de candidatures. Au bout de deux semaines, on ne sait plus à qui on a écrit, quand, ni qui n'a jamais répondu. On oublie de relancer, et l'annonce a parfois disparu du site quand l'entreprise appelle enfin.

## Ce que fait l'extension

| Fonction | En simple |
| --- | --- |
| **Enregistrer en un clic** | Sur une page d'offre, clique sur l'icône : le poste, l'entreprise, le lieu et le contrat sont remplis tout seuls. Une copie du texte est gardée, même si l'annonce disparaît. |
| **Savoir qui relancer** | L'extension compte en jours ouvrés. Elle connaît les week-ends et les jours fériés français. L'icône affiche le nombre de relances à faire. |
| **Écrire la relance** | Un message prêt à relire, avec le bon nom, le bon poste et la bonne date. Rien n'est envoyé sans toi. |
| **Repérer les arnaques** | RIB demandé, caution à payer, contact par WhatsApp… Chaque alerte cite la phrase de l'offre et explique pourquoi c'est suspect. |
| **Repérer les annonces d'écoles** | Beaucoup d'offres « alternance » sont publiées par des écoles qui cherchent des élèves. L'extension te le signale. |
| **Comparer tes compétences** | Tu vois ce que l'offre demande et ce que tu as déjà. |
| **Comprendre tes résultats** | Au bout de combien de temps on te répond, quel site marche le mieux, quelles entreprises ne répondent jamais. |
| **Garder le contrôle** | Sauvegarde chiffrée, export Excel (CSV), export agenda (ICS), import de ton ancien tableau. |

<p>
  <img src="docs/images/popup-offer.png" width="300" alt="Fenêtre de l'extension avec les informations de l'offre déjà remplies">
  <img src="docs/images/popup-scam.png" width="300" alt="Fenêtre de l'extension avec une alerte : plusieurs signes d'arnaque">
</p>

![Fiche d'une candidature avec le message de relance, l'historique et les compétences](docs/images/fiche.png)

![Statistiques : courbe des réponses dans le temps et réponses par site](docs/images/statistiques.png)

<details>
<summary>Autres captures : liste, tableau en mode sombre, réglages</summary>

![Liste des candidatures avec recherche et filtre](docs/images/liste.png)
![Tableau par étape en mode sombre](docs/images/tableau.png)
![Réglages](docs/images/reglages.png)

</details>

Les entreprises des captures sont inventées. Tu peux charger ces mêmes exemples depuis les réglages, puis les retirer.

## Installation

L'extension n'est pas encore sur les boutiques. Elle s'installe à la main, en une minute.

**Chrome, Edge, Brave**

1. Télécharge le projet : bouton **Code**, puis **Download ZIP**, et décompresse-le.
2. Ouvre `chrome://extensions` (ou `edge://extensions`).
3. Active le **mode développeur**.
4. Clique sur **Charger l'extension non empaquetée** et choisis le dossier `src`.

**Firefox** (version 140 ou plus récente)

1. Lance `python tools/build.py`.
2. Ouvre `about:debugging#/runtime/this-firefox`.
3. Clique sur **Charger un module complémentaire temporaire** et choisis `dist/firefox/manifest.json`.

Firefox retire une extension temporaire quand tu le fermes. Fais une sauvegarde avant.

## Utilisation

1. Ouvre une offre d'emploi.
2. Clique sur l'icône jaune, ou `Alt` + `Maj` + `P`.
3. Vérifie les champs, puis clique sur **J'ai postulé** ou **Postuler plus tard**.
4. Quand un chiffre apparaît sur l'icône, ouvre **Mon suivi** : les relances du jour t'attendent.

## Vie privée et sécurité

- **Aucune donnée n'est envoyée.** L'extension s'interdit elle-même toute connexion (`connect-src 'none'`) : même un bug ne pourrait pas envoyer tes données depuis ses pages.
- **Elle ne lit une page que si tu cliques.** Elle n'a pas accès à ta navigation.
- **Tes sauvegardes peuvent être chiffrées** avec un mot de passe. Si tu l'oublies, personne ne peut les ouvrir.
- **Aucune bibliothèque externe.** Tout le code qui s'exécute est dans ce dépôt.

Détails dans [PRIVACY.md](PRIVACY.md).

## Limites à connaître

- **Les alertes sont des indices, pas des preuves.** Une offre sans alerte peut être une arnaque, et une offre honnête peut déclencher une alerte.
- **La lecture automatique dépend des sites.** Elle a été vérifiée sur de vraies offres France Travail. LinkedIn, Indeed, HelloWork, Welcome to the Jungle et Apec ont des règles dédiées, mais elles n'ont pas pu être testées automatiquement, car ces sites bloquent les robots. Si un champ est faux, tu peux le corriger avant d'enregistrer.
- **Les statistiques demandent du volume.** Il faut au moins 8 candidatures et 3 réponses pour voir une prévision.
- **Les données ne se synchronisent pas** entre deux ordinateurs. Utilise la sauvegarde pour les déplacer.
- L'interface est en français, car l'outil vise le marché français.

## Comment ça marche

```text
Page de l'offre
   │  clic sur l'icône
   ▼
content/collect.js     lit la page, une seule fois
   ▼
lib/extract.js         trouve le poste, l'entreprise, le lieu
lib/scam.js            cherche les signes d'arnaque
lib/skills.js          compare les compétences
   ▼
lib/store.js           enregistre dans IndexedDB, sur ton ordinateur
   ▼
lib/model.js           calcule l'étape et la prochaine relance
   ├── background.js   chiffre sur l'icône, rappel du jour
   └── dashboard/      liste, tableau, fiche, statistiques
```

Quelques choix techniques, expliqués simplement :

- **On enregistre des événements, pas un état.** Une candidature est une suite de faits : envoyée le 3, relancée le 12, refusée le 20. L'étape et la prochaine relance sont recalculées à partir de cette liste. Annuler, c'est retirer le dernier fait.
- **Les délais tiennent compte des silences en cours.** Une candidature envoyée hier n'est pas un échec, elle attend. La méthode de Kaplan-Meier, utilisée en médecine, gère ce cas. Une moyenne simple serait fausse.
- **L'incertitude est affichée.** 1 réponse sur 1 ne veut pas dire 100 % de réussite. Les intervalles à 95 % évitent de tirer des conclusions trop vite.
- **Des règles lisibles pour les arnaques.** Elles montrent la phrase en cause. Tu peux vérifier et juger toi-même.

## Développement et tests

Il faut Python 3.11 ou plus récent. Node.js n'est pas nécessaire.

```sh
python -m venv .venv
.venv/Scripts/activate            # Linux et macOS : source .venv/bin/activate
pip install -r tests/requirements.txt
playwright install chromium

python tools/build.py             # paquets Chrome et Firefox dans dist/
python tests/unit.py              # calculs, dates, arnaques, chiffrement
python tests/e2e.py               # l'extension dans un vrai Chromium
python tests/firefox.py           # le paquet Firefox dans un vrai Firefox
```

---

## In English

PasDeNouvelles ("no news") is a job application tracker for Chrome and Firefox. It captures a job posting in one click, tells you who to follow up with and when, drafts the follow-up message, and flags likely scams with the exact sentence that triggered each warning. The UI is in French because it targets the French job market.

### Technical highlights

- **Manifest V3, vanilla ES modules, zero runtime dependency, no bundler.** The `src` folder loads as is in Chrome. The Firefox build only changes the manifest.
- **Least privilege.** `activeTab` and `scripting` on user gesture, `alarms`, `notifications`. No host permission.
- **Strict CSP.** `default-src 'none'` and `connect-src 'none'` on extension pages. An end-to-end test asserts that no request leaves them.
- **No raw HTML sink.** The DOM builder only creates text nodes, and the build fails on `innerHTML`, `eval` or any network API.
- **Extraction pipeline.** JSON-LD `JobPosting`, then per-site adapters, then heuristics. It pierces open shadow roots, ignores hidden headings, and rejects stale structured data left by single-page apps.
- **Event-sourced model.** Status, waiting time and next action are derived from an append-only event list.
- **French business calendar.** Public holidays are computed, including those that depend on Easter.
- **Survival analysis.** Kaplan-Meier estimator with right-censoring and log-log 95% intervals, checked against the Freireich (1963) reference dataset. Wilson intervals for answer rates.
- **Explainable scam detection.** Weighted rules combined with a noisy-OR, negation handling, and quoted evidence.
- **Encrypted backups.** AES-256-GCM with a PBKDF2-SHA-256 key (600,000 iterations) through WebCrypto.
- **Safe exports.** CSV formula injection is neutralised. ICS lines are folded at 75 bytes.
- **Reproducible builds.** Same source and same Python version give the same zip, byte for byte.

### Threat model, in short

| Threat | Mitigation |
| --- | --- |
| A job page injects markup into the extension | Text nodes only, strict CSP, inert `DOMParser` documents |
| A malicious backup or CSV file | Every field is validated and bounded, key derivation cost is capped |
| Data exfiltration through a bug | `connect-src 'none'`, no host permission |
| A stolen backup file | Optional authenticated encryption |
| A CSV opened in Excel runs a formula | Leading `=`, `+`, `-`, `@` are escaped |

Out of scope: malware on the computer, or someone with access to the unlocked browser profile. IndexedDB is not encrypted at rest.

## Licence

[MIT](LICENSE)
