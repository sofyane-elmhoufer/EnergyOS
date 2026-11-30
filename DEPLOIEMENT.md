# Mettre EnergyOS en ligne gratuitement (Render + Neon + Brevo)

Le site React et l'API FastAPI tournent dans **un seul service Docker** (voir `Dockerfile`). Trois comptes gratuits
sont nécessaires, et vous seul pouvez les créer :

| Service | Rôle | Gratuit |
|---|---|---|
| [Neon](https://neon.tech) | Base PostgreSQL : comptes, dossiers clients, journal | Oui, permanent |
| [Brevo](https://www.brevo.com) | Envoi des devis par e-mail (API HTTPS) | Oui, quota quotidien limité |
| [Render](https://render.com) | Héberge le site et l'API | Oui, le site s'endort après 15 min sans visite (réveil en ~1 min) |

Pourquoi Brevo : Render gratuit bloque les ports SMTP (Gmail) depuis septembre 2025 ; Brevo envoie par HTTPS.

## 1. Neon : la base de données

1. Créer un compte sur neon.tech (bouton « Sign up with GitHub »).
2. **Create project** : nom `energyos`, région **Europe (Frankfurt)**.
3. Dans **Connection string**, copier l'adresse qui commence par `postgresql://…` et se termine par `?sslmode=require`.
   C'est la valeur de `DATABASE_URL` (secrète : ne la publiez nulle part).

Les tables sont créées automatiquement au premier démarrage.

## 2. Brevo : l'envoi des devis

1. Créer un compte gratuit sur brevo.com.
2. **Senders, Domains & Dedicated IPs → Senders → Add a sender** : `energyos.inc@gmail.com`, puis cliquer sur le lien
   de validation reçu dans cette boîte Gmail.
3. **SMTP & API → API Keys → Generate a new API key** : copier la clé (`xkeysib-…`). C'est `BREVO_API_KEY`.

## 3. Render : le site

1. Créer un compte sur render.com (« Sign up with GitHub »).
2. **New + → Web Service → Public Git Repository** : `https://github.com/sofyane-elmhoufer/EnergyOS`.
3. Réglages :
   - **Name** : `energyos` (l'adresse sera `https://energyos.onrender.com` ; si le nom est pris, Render en propose un autre :
     utilisez alors cette adresse dans `ENSA_ALLOWED_HOSTS` et `ENSA_ALLOWED_ORIGINS`) ;
   - **Branch** : `main` (ou la branche à tester tant que les pull requests ne sont pas fusionnées) ;
   - **Language** : Docker ; **Region** : Frankfurt ; **Instance type** : Free.
4. **Environment Variables** (bouton « Add Environment Variable » pour chacune) :

| Nom | Valeur |
|---|---|
| `DATABASE_URL` | l'adresse Neon de l'étape 1 |
| `GROQ_API_KEY` | votre clé Groq (agent IA) |
| `BREVO_API_KEY` | la clé Brevo de l'étape 2 |
| `BREVO_SENDER_EMAIL` | `energyos.inc@gmail.com` |
| `ENSA_ADMIN_EMAIL` | l'e-mail du premier administrateur |
| `ENSA_ADMIN_PASSWORD` | son mot de passe (solide, 8 caractères minimum) |
| `ENSA_ADMIN_NAME` | son nom |
| `ENSA_ALLOWED_HOSTS` | `energyos.onrender.com` |
| `ENSA_ALLOWED_ORIGINS` | `https://energyos.onrender.com,capacitor://localhost,http://localhost` |

5. **Advanced → Health Check Path** : `/api/health`.
6. **Create Web Service**. La première compilation prend environ 5 minutes ; le site est ensuite à l'adresse affichée
   en haut de la page Render.

Le premier administrateur est créé automatiquement au premier démarrage. Connectez-vous, puis créez les autres comptes
(commercial, technicien) dans **Utilisateurs**. Vous pouvez ensuite retirer `ENSA_ADMIN_PASSWORD` des variables
d'environnement de Render.

**Ne définissez pas les variables `ENSA_DEMO_*` sur Render.** Elles créent des comptes et des dossiers d'exemple, utiles
pour tester sur votre ordinateur ; sur un site public, ce seraient des comptes connus avec des mots de passe de test.

## Mises à jour

À chaque changement sur la branche choisie : Render → votre service → **Manual Deploy → Deploy latest commit**
(le déploiement automatique demande que le propriétaire du dépôt connecte Render à GitHub).

## Vérifier en local avant de déployer

```bash
docker build -t energyos .
docker run -p 8000:8000 --env-file backend/.env -e ENSA_ALLOWED_HOSTS=localhost -v energyos-data:/data energyos
```

Puis ouvrir http://localhost:8000.

## Application mobile

Une fois le site en ligne, compiler l'appli avec son adresse : `VITE_API_BASE_URL=https://energyos.onrender.com npm run mobile:sync`
(voir `MOBILE.md`).
