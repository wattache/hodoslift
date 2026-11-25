# ============================================================================
# DICTÉE — brokkr transcrit la voix du coach par Speech-to-Text (Chirp 3)
#
# `api-python/app/entrainement/dictee.py` appelle le point régional `eu` avec
# l'identité de brokkr : il lui faut l'API et le droit de reconnaître. Aucun
# secret, aucune ressource Speech à créer — le reconnaisseur `_` est implicite.
# ============================================================================

resource "google_project_iam_member" "brokkr_speech_client" {
  project    = var.project_id
  role       = "roles/speech.client"
  member     = "serviceAccount:${google_service_account.brokkr.email}"
  depends_on = [google_project_service.apis]
}
