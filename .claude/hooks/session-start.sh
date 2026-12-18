#!/bin/bash
#
# Hook SessionStart de Claude Code : installe Graphify dans les sessions cloud
#
# Responsabilité :
# - Ne fait rien hors des sessions cloud (CLAUDE_CODE_REMOTE != true) : en local,
#   Graphify s'installe une fois à la main (`pip install graphifyy && graphify install`).
# - Installe le paquet PyPI `graphifyy` (CLI `graphify`) dans le Python du conteneur
#   s'il manque ou n'est pas à la version voulue, puis le skill `/graphify`
#   dans ~/.claude/skills/graphify s'il manque.
# - Marque ce skill `disable-model-invocation: true` : il ne se lance que sur /graphify.
# - Ne refait rien si tout est déjà en place (le hook tourne à chaque démarrage,
#   reprise, /clear et compactage).
#
# Options disponibles : aucune (lit sur stdin le JSON de l'évènement SessionStart, non utilisé).
#
# Exemples d'utilisation :
#   Déclaré dans .claude/settings.json (hooks.SessionStart). Test manuel depuis la racine :
#   CLAUDE_CODE_REMOTE=true bash .claude/hooks/session-start.sh < /dev/null

set -euo pipefail

if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
  exit 0
fi

# POURQUOI : version figée pour ne pas exécuter à chaque session une version publiée
# du jour sans relecture. Monter ce numéro pour mettre Graphify à jour.
GRAPHIFY_VERSION=0.9.129

if [ "$(python3 -I -c 'import importlib.metadata as m; print(m.version("graphifyy"))' 2>/dev/null)" != "$GRAPHIFY_VERSION" ]; then
  python3 -m pip install --quiet --disable-pip-version-check --root-user-action=ignore "graphifyy==$GRAPHIFY_VERSION"
fi

if [ ! -f "$HOME/.claude/skills/graphify/SKILL.md" ]; then
  graphify install --platform claude > /dev/null
fi

# POURQUOI : Graphify ne sert que de temps en temps. Sans ce drapeau, sa description
# (« Use for any question about a codebase ») le déclenche d'office à chaque question
# sur le code ; avec, il ne part que sur /graphify.
GRAPHIFY_SKILL="$HOME/.claude/skills/graphify/SKILL.md"
if ! grep -q '^disable-model-invocation:' "$GRAPHIFY_SKILL"; then
  sed -i '0,/^description:/s//disable-model-invocation: true\n&/' "$GRAPHIFY_SKILL"
fi
