# ============================================================================
# RÉDACTION ASSISTÉE DE LA TRAME — la clé de l'API Anthropic de brokkr
#
# brokkr traduit les retouches qu'un coach DÉCRIT en gestes sur la trame
# (`api-python/app/entrainement/redacteur.py`). Sans clé, la brique est éteinte :
# la route refuse et le front ne montre pas la zone.
#
# ⚠️ L'ORDRE DU PREMIER `apply`, et il compte : Cloud Run refuse une révision qui
# référence un secret SANS version, et le bloc `data` ci-dessous échoue de même.
#
#   1. terraform apply -target=google_secret_manager_secret.anthropic_api_key
#   2. gcloud secrets versions add brokkr-anthropic-api-key --data-file=-
#      (coller la clé, puis Ctrl-D — jamais en argument, ni recopiée à la main)
#   3. terraform apply
#
# Le plafond de dépense se pose sur la clé, dans la console Anthropic : pas de
# limiteur dans le code.
# ============================================================================

resource "google_secret_manager_secret" "anthropic_api_key" {
  secret_id = "brokkr-anthropic-api-key"
  replication {
    auto {}
  }
  depends_on = [google_project_service.apis]
}

# La dernière version du secret, LUE et non gérée — même modèle que la clé VAPID
# (push.tf). Une rotation passe par `gcloud secrets versions add`, puis un `apply`.
data "google_secret_manager_secret_version" "anthropic_api_key" {
  secret = google_secret_manager_secret.anthropic_api_key.secret_id
}

resource "google_secret_manager_secret_iam_member" "brokkr_anthropic" {
  secret_id = google_secret_manager_secret.anthropic_api_key.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.brokkr.email}"
}
