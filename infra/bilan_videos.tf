# Le seau des VIDÉOS D'ATHLÈTE du bilan kiné : ce que l'athlète filme de ses
# tests, sous les angles que le kiné demande.
#
# ⚠️ UNE DONNÉE DE SANTÉ NOMINATIVE — le corps de l'athlète en test. Seau PRIVÉ,
# et SÉPARÉ de tout le reste : ni le seau public du site (`public_media.tf`), ni
# celui des images de démonstration (`scaleway.tf`), qui ne sont sensibles en
# rien. Le jour où FRE-58 impose un périmètre HDS, ce qui doit y entrer tient
# dans ce fichier.
#
# ⚠️ LE FICHIER NE PASSE PAS PAR BROKKR. Aucune limite de taille n'est posée sur
# une vidéo, et Cloud Run plafonne une requête à 32 Mo. Brokkr ouvre une session
# d'envoi et en rend l'adresse ; le navigateur y dépose le fichier, d'où le CORS.
# La lecture se fait par une adresse signée et courte, que brokkr délivre à
# l'athlète ou à son kiné seulement (`routes_bilan_videos.py`).

locals {
  bilan_videos_bucket_name = "${var.project_id}-bilan-videos"
}

resource "google_storage_bucket" "bilan_videos" {
  name                        = local.bilan_videos_bucket_name
  project                     = var.project_id
  location                    = var.storage_location
  uniform_bucket_level_access = true

  # ⚠️ "enforced" : aucune IAM ne peut ouvrir ce seau à `allUsers`, même posée
  # par erreur. C'est la politique OPPOSÉE à celle du seau public, parce que
  # l'usage est opposé.
  public_access_prevention = "enforced"

  # On ne détruit jamais un seau qui contient de la donnée par simple `apply`.
  force_destroy = false

  # ⚠️ UNE VIDÉO RETIRÉE RESTE RÉCUPÉRABLE SEPT JOURS, puis disparaît pour de
  # bon. C'est le filet contre un effacement fautif (brokkr efface l'objet quand
  # sa ligne part) ; ce n'est pas une archive, et le délai ne s'allonge pas sans
  # en parler : une donnée de santé « supprimée » qui traîne des mois ne l'est pas.
  soft_delete_policy {
    retention_duration_seconds = 604800
  }

  # ⚠️ CE BLOC N'EST PAS UNE BARRIÈRE. Le navigateur dépose le fichier par des
  # `PUT` sur une adresse de session, et une adresse de session répond à TOUTES
  # les origines, quoi que dise ce bloc (mesuré sur ce seau). Ce qui protège
  # l'envoi, c'est que l'adresse ne se donne qu'à qui a passé la garde du bilan.
  # Il ne vaut que pour une requête directe au seau depuis un navigateur — que
  # rien ne fait aujourd'hui : un `<video src>` est une requête simple.
  cors {
    origin          = var.bilan_videos_origines
    method          = ["PUT"]
    response_header = ["Content-Type", "Content-Range", "Range"]
    max_age_seconds = 3600
  }

  labels = {
    app     = var.app_name
    purpose = "bilan-videos"
  }

  depends_on = [google_project_service.apis]
}

# Brokkr ouvre les sessions d'envoi, constate l'arrivée d'un objet et l'efface
# quand sa ligne part. `objectAdmin` et non `objectCreator` : ce dernier ne lit
# ni ne supprime. Portée limitée à CE seau.
resource "google_storage_bucket_iam_member" "bilan_videos_brokkr" {
  bucket = google_storage_bucket.bilan_videos.name
  role   = "roles/storage.objectAdmin"
  member = "serviceAccount:${google_service_account.brokkr.email}"
}

# ⚠️ CE QUI PERMET DE SIGNER UNE ADRESSE DE LECTURE. Cloud Run n'a pas de clé
# privée : la signature V4 passe par l'API IAM (`signBlob`), que le service
# n'appelle pour lui-même qu'avec ce rôle SUR LUI-MÊME. Sans lui, l'envoi marche
# et la lecture rend 503 — un défaut qui ne se verrait qu'au premier visionnage.
resource "google_service_account_iam_member" "brokkr_signe_pour_lui_meme" {
  service_account_id = google_service_account.brokkr.name
  role               = "roles/iam.serviceAccountTokenCreator"
  member             = "serviceAccount:${google_service_account.brokkr.email}"
}

output "bilan_videos_bucket" {
  description = "Seau privé des vidéos d'athlète du bilan kiné"
  value       = google_storage_bucket.bilan_videos.name
}
