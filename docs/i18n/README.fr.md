<div align="center">
  <img src="../../assets/icons/icon.png" alt="DSH Switch" width="88" height="88" />
  <h1>DSH Switch</h1>
  <p><strong>Mode officiel pour le travail quotidien, mode patché à la demande — lanceur double mode et outil de récupération pour DeepSeek Harness sur Windows</strong></p>

  <p>
    <a href="https://github.com/tacitkiln/dsh-switch/releases"><img src="https://img.shields.io/github/v/release/tacitkiln/dsh-switch?display_name=tag&style=flat&color=2F81F7" alt="Release" height="20" /></a>
    <a href="https://github.com/tacitkiln/dsh-switch/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/tacitkiln/dsh-switch/ci.yml?branch=main&style=flat&label=CI" alt="CI" height="20" /></a>
    <img src="https://img.shields.io/badge/Windows-x64-30363D?style=flat" alt="Windows x64" height="20" />
    <a href="../../LICENSE"><img src="https://img.shields.io/github/license/tacitkiln/dsh-switch?style=flat&color=30363D" alt="MIT License" height="20" /></a>
  </p>

  <p>
    <a href="../../README.md">English</a> ·
    <a href="./README.zh-CN.md">简体中文</a> ·
    <strong>Français</strong> ·
    <a href="./README.ru.md">Русский</a> ·
    <a href="./README.es.md">Español</a>
  </p>

  <p>
    <a href="https://github.com/tacitkiln/dsh-switch/releases/latest"><img src="https://img.shields.io/badge/T%C3%A9l%C3%A9charger-Windows%20x64-2F81F7?style=for-the-badge" alt="Télécharger" height="28" /></a>
    &nbsp;
    <a href="#quick-start"><img src="https://img.shields.io/badge/D%C3%A9marrage-3%20%C3%89tapes-24292F?style=for-the-badge" alt="Démarrage rapide" height="28" /></a>
  </p>

  <br />

  <p>
    <img src="../assets/screenshot-home.png" alt="Écran d'accueil DSH Switch" width="440" />
  </p>
</div>

---

## Pourquoi DSH Switch ?

Si vous utilisez [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) sur Windows, vous connaissez probablement ce dilemme :

- **Pour le travail quotidien, vous voulez des garde-fous complets** : lorsque vous manipulez de vrais dépôts ou des fichiers importants, vous souhaitez conserver les politiques de sécurité officielles, les validations par défaut et les mises à jour normales.
- **Pour certaines sessions, vous souhaitez plus de liberté** : par exemple, installer une extension locale telle que `dsh-purge` pour utiliser des règles personnalisées, l'écriture créative, le NSFW ou des expérimentations sans restrictions par défaut.

Le problème est qu'**un patch appliqué directement dans le dossier d'installation fonctionne en tout-ou-rien** :

1. **Les garde-fous restent abaissés en permanence** : même lorsque vous revenez à votre travail quotidien, le client continue de tourner avec des restrictions réduites.
2. **Revenir à la version officielle propre est fastidieux** : pour tester un comportement officiel ou appliquer une mise à jour, l'archive d'origine a déjà été modifiée, obligeant souvent à nettoyer manuellement ou réinstaller.
3. **Les mises à jour de DSH peuvent casser le patch silencieusement** : difficile ensuite de savoir si le problème vient de DSH ou d'un décalage du patch.

**DSH Switch sépare strictement le mode officiel et le mode patché pour basculer à la demande sans altérer votre installation.**

- Cliquez sur **DSH officiel** pour vos tâches habituelles : utilise l'archive officielle intacte avec les garde-fous et les mises à jour automatiques activés.
- Cliquez sur **DSH patché** pour activer votre extension locale : prépare et vérifie une image isolée dans un cache dédié, met en pause les mises à jour automatiques et permet de revenir en arrière en un clic.
- Cliquez sur **Récupération d'urgence** à tout moment pour restaurer proprement le mode officiel.
- **Vos réglages personnels restent intacts** : quel que soit le mode choisi, DSH Switch ne modifie que l'état de l'extension gérée et le canal de mise à jour associé. Vos **espaces de travail, historiques de conversations, autres plugins et préférences personnelles ne sont jamais modifiés**.

> **Portée du projet** : DSH Switch est un utilitaire communautaire open-source indépendant pour l'application Windows [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness), sans affiliation avec DeepSeek AI. Il **n'inclut ni ne distribue aucun patch ou extension tiers**.

---

## Comparatif des deux modes

| Critère | Mode officiel (Official DSH) | Mode patché (Patched DSH) |
|---|---|---|
| **Usage recommandé** | Développement quotidien, fichiers importants, mises à jour officielles | Règles personnalisées, création / NSFW, tests d'extensions |
| **Archive officielle DSH** | Lancée directement et protégée contre toute écriture | Conservée intacte ; exécution d'une image isolée en cache |
| **Garde-fous et extension gérée** | Extension de patch désactivée ; comportement officiel rétabli | Extension compatible installée localement activée (droits utilisateur) |
| **Mises à jour automatiques DSH** | Activées normalement | Mises en pause automatiquement pour éviter tout conflit |
| **Vos données et autres réglages** | Intacts (espaces de travail, conversations, autres plugins, préférences) | Intacts (espaces de travail, conversations, autres plugins, préférences) |

---

## Fonctionnalités clés

- **Bascule en un clic avec fermeture automatique optionnelle**  
  Interface épurée (DSH officiel / DSH patché / Récupération d'urgence) et option pour fermer Switch automatiquement après un lancement vérifié.
- **Vérification en 8 points avant lancement (fail-closed)**  
  Contrôle la structure des fichiers, l'origine de l'archive, l'identité de l'hôte, les entrées d'extension, l'intégrité de l'image, l'état du profil, le canal de mise à jour et les processus DSH actifs. En cas d'anomalie, Switch s'arrête et explique la cause sans rien écraser.
- **Rapport de compatibilité et de dérive**  
  Affiche dans **Outils** les extensions détectées (niveau 1 pour la famille `dsh-purge`) ainsi que les cibles qui n'ont pas correspondu après une mise à jour de DSH.
- **Double niveau de récupération**  
  Bouton **Récupération d'urgence** intégré et guide de récupération hors ligne fourni en 5 langues dans le dossier d'installation.
- **Export diagnostique anonymisé**  
  Exporte un fichier ZIP expurgé (aucune conversation, aucun fichier personnel ni chemin privé) pour faciliter le dépannage.
- **5 langues natives et désinstallation sûre**  
  Interface, messages d'erreur, installateur NSIS et guide hors ligne en **English, 简体中文, Français, Русский et Español**. Le désinstalleur vérifie DSH et restaure le mode officiel si nécessaire avant de supprimer uniquement les fichiers de Switch.

<details>
<summary><strong>Aperçu : vue Outils (vérification en 8 points, stockage et compatibilité)</strong></summary>
<br />
<p align="center">
  <img src="../assets/screenshot-tools.png" alt="Outils et liste de vérification DSH Switch" width="420" />
</p>
</details>

---

<a id="quick-start"></a>
## Démarrer en 3 étapes

### Étape 1 : Télécharger

Téléchargez la dernière version depuis [GitHub Releases](https://github.com/tacitkiln/dsh-switch/releases/latest) (**Windows 10/11 x64** uniquement) :

| Archive | Description |
|---|---|
| `DSH-Switch-Setup-1.0.0-win-x64.exe` | **Installateur (recommandé)** — installation par utilisateur, raccourcis automatiques, sans droits administrateur |
| `DSH-Switch-1.0.0-win-x64-portable.zip` | **Version portable** — décompressez dans un dossier local et lancez directement |

> **À propos de Windows SmartScreen**  
> Les binaires open-source ne disposant pas encore de certificat de signature commercial, Windows SmartScreen peut afficher un avertissement au premier lancement. Vous pouvez vérifier l'intégrité du fichier avec `SHA256SUMS.txt` dans PowerShell :
>
> ```powershell
> Get-FileHash .\DSH-Switch-Setup-1.0.0-win-x64.exe -Algorithm SHA256
> ```

### Étape 2 : Vérifier l'emplacement de DSH

Ouvrez **DSH Switch** : il détecte automatiquement l'installation standard de DSH. Pour un dossier personnalisé, utilisez **Paramètres → Parcourir et sélectionner DSH…**.

### Étape 3 : Choisir un mode et attendre la confirmation

- Travail quotidien : cliquez sur **DSH officiel**.
- Mode extension : assurez-vous qu'une extension compatible est installée dans DSH, puis cliquez sur **DSH patché**.
- Retour arrière : cliquez sur **Récupération d'urgence**.

> **Temps de lancement attendu (à savoir)**  
> **DSH Switch n'est pas un raccourci instantané en 0,5 seconde : un lancement prend généralement 10 à 15 secondes** (un peu plus lors de la toute première préparation de l'image patchée ou juste après une mise à jour de DSH/extension).  
> Ce délai correspond aux contrôles indispensables : vérification de l'arrêt complet des anciens processus → contrôle en 8 points → bascule sécurisée de l'agencement isolé → lancement de DSH et attente d'un accusé de démarrage vérifié.

---

## FAQ

<details>
<summary><strong>Le changement de mode modifie-t-il mes conversations, espaces de travail ou autres plugins ?</strong></summary>

Non. En fonctionnement normal, DSH Switch ne modifie que l'activation de l'extension de patch gérée et le canal de mise à jour associé. Vos espaces de travail, historiques de conversations, autres plugins et réglages personnels restent totalement intacts.
</details>

<details>
<summary><strong>Pourquoi le lancement prend-il 10 à 15 secondes ?</strong></summary>

Contrairement à un raccourci classique qui lance l'exécutable à l'aveugle, DSH Switch vérifie le verrou exclusif, exécute les 8 contrôles d'intégrité, bascule la disposition isolée puis confirme le démarrage effectif dans le mode demandé. Lorsque les versions n'ont pas changé, l'image en cache vérifiée est réutilisée directement.
</details>

<details>
<summary><strong>Dois-je encore sauvegarder manuellement <code>app.asar</code> ?</strong></summary>

Non. L'archive officielle vérifiée est conservée dans un espace protégé et un guide de récupération hors ligne est inclus dans le dossier d'installation.
</details>

<details>
<summary><strong>Comment mettre à jour DSH vers une nouvelle version officielle ?</strong></summary>

Basculez d'abord en **DSH officiel** (où les mises à jour automatiques sont actives), laissez DSH se mettre à jour puis fermez-le. Au prochain lancement en mode patché, Switch détecte la nouvelle version hôte, reconstruit une image isolée propre et affiche la compatibilité dans **Outils**.
</details>

<details>
<summary><strong>DSH Switch collecte-t-il des données ou se connecte-t-il en arrière-plan ?</strong></summary>

Non. Aucune télémétrie ni connexion en arrière-plan. La seule requête réseau a lieu lorsque vous cliquez manuellement sur **Rechercher des mises à jour** dans les Paramètres (API GitHub Releases).
</details>

---

## Limites de sécurité

- **Aucune élévation de privilèges** : installation, bascule et désinstallation s'exécutent uniquement avec les droits utilisateur standard (pas d'invite UAC).
- **Zéro télémétrie** : aucune donnée d'utilisation ni contenu personnel envoyé.
- **Transparence sur les extensions** : lorsque vous choisissez **DSH patché**, le code de votre extension locale s'exécute avec vos droits utilisateur. N'installez que des extensions de confiance.
- **Signalement de vulnérabilité** : n'ouvrez pas d'issue publique ; suivez [SECURITY.md](../../SECURITY.md) via GitHub Private Vulnerability Reporting.

---

## Compiler et tester depuis les sources

Prérequis : **Windows x64**, **Node.js 22+** et **.NET Framework 4.x (`csc.exe`)** intégré à Windows.

```powershell
npm ci
npm run check
npm run test:unit
npm run test:shell
npm run build:win
npm run test:artifact
```

---

## Licence

Distribué sous licence [MIT](../../LICENSE).
