# ============================================================================
# RÉDACTION ASSISTÉE DE LA TRAME — l'identité de brokkr auprès d'Anthropic
#
# brokkr traduit les retouches qu'un coach DÉCRIT en gestes sur la trame
# (`api-python/app/entrainement/redacteur.py`).
#
# ⚠️ AUCUN SECRET ICI, et c'est voulu : brokkr s'authentifie par FÉDÉRATION
# D'IDENTITÉ. Il présente à Anthropic le jeton Google de son compte de service
# (`google_service_account.brokkr`), qu'Anthropic échange contre un accès court.
# Ce qui autorise, c'est la règle de fédération posée dans la console Anthropic :
# elle n'accepte que ce compte de service-là (`sub` = son identifiant unique,
# `email` = son adresse), pour l'audience `https://api.anthropic.com`.
#
# Les valeurs ci-dessous sont des IDENTIFIANTS, rendus par l'assistant « Connect
# workload » de la console (émetteur Google Cloud). Elles ne donnent aucun accès
# sans le jeton Google du compte de service.
#
# Règle ou organisation VIDE = brique éteinte : la route refuse, et le front ne
# montre pas la zone.
#
# ⚠️ S'APPLIQUE CIBLÉ : `terraform apply -target=google_cloud_run_v2_service.brokkr`.
# Tant que la pile Scaleway (scaleway_*.tf) n'est pas appliquée, un `apply` sans
# cible la créerait entière.
#
# ⚠️ PAS SUR SCALEWAY : hors de Google Cloud, brokkr n'a pas de jeton Google à
# présenter. La pile Scaleway devra déclarer son propre émetteur, ou porter une
# clé d'API (`ANTHROPIC_API_KEY`, qui l'emporte sur la fédération).
#
# Le plafond de dépense se pose sur l'espace de travail, dans la console
# Anthropic : pas de limiteur dans le code.
# ============================================================================

locals {
  anthropic_organization_id    = "a2502dea-3335-41d1-b847-72a2ffd0a455"
  anthropic_workspace_id       = "wrkspc_01MPUa6gQuaohGP228PCYuH2"
  anthropic_federation_rule_id = "fdrl_01XeAhv8mHUCJdUaurfY1FJi" # la règle `brokkr-cloud-run`
  anthropic_service_account_id = "svac_01Jhf8LQjszrfygGkkzeuUbo" # le compte de service `brokkr` côté Anthropic
}
