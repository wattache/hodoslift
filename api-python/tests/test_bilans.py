"""Les BILANS d'un athlète — `docs/bilan-kine.md`.

⚠️ CE QUE CES SPECS GARDENT EN PRIORITÉ, dans cet ordre :

  1. LA FRONTIÈRE D'ACCÈS. Le bilan est le seul domaine dont le coach est exclu :
     il porte des antécédents et des pathologies, qui ne sont pas de la donnée
     d'entraînement (§8). Une route ajoutée distraitement en `owner_or_staff`
     ouvrirait le dossier médical à tout le staff sans qu'aucun écran ne change —
     d'où un test qui balaie TOUTES les routes plutôt que chacune la sienne.

  2. L'INSTANTANÉ (§3.1). Un bilan copie son modèle à la création. Modifier le
     modèle ensuite ne doit RIEN changer aux bilans déjà ouverts : sans cette
     garantie, une retouche légitime de la kiné réécrirait le passé en silence.
"""

import pytest
from sqlalchemy import text
from tests.conftest import AUTH

_AUTH = AUTH
_ATH = "aaaaaaaa-1111-1111-1111-111111111111"


@pytest.fixture
def monde(pg):
    """Un athlète, son coach, son kiné, un intrus — et un modèle de bilan.

    Le modèle est MINIMAL MAIS REPRÉSENTATIF : trois tests qui couvrent les trois
    formes que le domaine connaît (mesuré bilatéral, mesuré sans côté, non
    mesuré). Semer les 32 vrais tests rendrait chaque spec de finalisation
    interminable sans rien prouver de plus."""
    pg.execute(text("INSERT INTO users (uid, email) VALUES "
                    "('coach-1','c@x.fr'), ('kine-1','k@x.fr'), "
                    "('uid-1','a@x.fr'), ('intrus','i@x.fr')"))
    pg.execute(text("INSERT INTO coaches (uid) VALUES ('coach-1')"))
    pg.execute(text("INSERT INTO kines (uid) VALUES ('kine-1')"))
    pg.execute(text(
        "INSERT INTO athletes (id, legacy_id, coach_uid, kine_uid, user_uid, first_name) "
        "VALUES (CAST(:a AS uuid),'a1','coach-1','kine-1','uid-1','A')"), {"a": _ATH})

    mid = pg.execute(text(
        "INSERT INTO bilan_modeles (nom) VALUES ('Bilan test') RETURNING id")).scalar()
    rid = pg.execute(text(
        "INSERT INTO bilan_rubriques (modele_id, libelle, ordre) "
        "VALUES (:m, 'Activation', 0) RETURNING id"), {"m": mid}).scalar()
    tests = {}
    for ordre, (cle, libelle, mesure, bilateral, charge) in enumerate([
        ("grip", "Grip", "secondes", True, 15),
        ("tronc", "Érecteur du rachis", "secondes", False, 40),
        ("mobilite", "Épaule — flexion", "aucune", False, None),
    ]):
        tests[cle] = str(pg.execute(text(
            "INSERT INTO bilan_tests (rubrique_id, libelle, mesure, bilateral, "
            "charge_kg, ordre) VALUES (:r, :l, :m, :b, :c, :o) RETURNING id"),
            {"r": rid, "l": libelle, "m": mesure, "b": bilateral,
             "c": charge, "o": ordre}).scalar())
    return {"pg": pg, "modele": str(mid), "rubrique": str(rid), "tests": tests}


def _creer(client, monde, date="2026-08-21", **corps):
    r = client.post("/athletes/a1/bilans", headers=_AUTH,
                    json={"date": date, "modeleId": monde["modele"], **corps})
    assert r.status_code == 201, r.text[:300]
    return r.json()


def _rattacher(monde, cle_test: str, medias: list) -> None:
    """Pose les images d'un test du modèle, dans l'ordre donné."""
    for ordre, media in enumerate(medias):
        monde["pg"].execute(text(
            "INSERT INTO bilan_test_medias (test_id, media_id, ordre) "
            "VALUES (CAST(:t AS uuid), :m, :o)"),
            {"t": monde["tests"][cle_test], "m": media, "o": ordre})


def _resultat(bilan: dict, libelle: str) -> dict:
    return next(r for r in bilan["resultats"] if r["testLibelle"] == libelle)


# --------------------------------------------------------------------------- #
# LA FRONTIÈRE D'ACCÈS — ce qui compte le plus ici
# --------------------------------------------------------------------------- #

def _toutes_les_operations(bilan: dict, modele_id: str) -> list:
    """Les SEPT opérations du domaine, corps compris. Écrite comme une fonction et
    non comme une liste figée : elle a besoin d'un bilan réel, sinon les routes qui
    en prennent l'identifiant rendraient 404 avant même d'atteindre
    l'autorisation — et le test passerait pour une raison qui n'a rien à voir."""
    b = bilan["id"]
    r = bilan["resultats"][0]["id"]
    return [
        ("get", "/athletes/a1/bilans", None),
        ("get", "/athletes/a1/bilans/modeles", None),
        ("post", "/athletes/a1/bilans", {"date": "2026-08-21", "modeleId": modele_id}),
        ("get", f"/athletes/a1/bilans/{b}", None),
        ("patch", f"/athletes/a1/bilans/{b}", {"notes": "vu par le coach"}),
        ("patch", f"/athletes/a1/bilans/{b}/resultats/{r}", {"mesureGauche": 30}),
        ("delete", f"/athletes/a1/bilans/{b}", None),
    ]


@pytest.mark.parametrize("i", range(7))
def test_le_COACH_est_refusé_sur_TOUTES_les_routes(auth_as, monde, i):
    """⚠️ LE TEST LE PLUS IMPORTANT DE CE FICHIER.

    `coach-1` gère bien cet athlète — il a accès à sa prog, son suivi, sa fiche.
    Il n'a RIEN ici, et c'est le seul endroit du produit où cette phrase est vraie.

    La règle maison veut qu'on ouvre large entre gens du staff, et elle est bonne
    pour ce qu'on programme. Elle ne peut pas décider seule de ce qui relève du
    secret médical : des antécédents et des pathologies ne sont pas de la donnée
    d'entraînement.

    Balayé sur les SEPT opérations et non sur une seule : le risque n'est pas qu'on
    se trompe une fois, c'est qu'on ajoute demain une route en `owner_or_staff` par
    habitude, et que rien ne le signale."""
    bilan = _creer(auth_as(uid="kine-1"), monde)
    methode, url, corps = _toutes_les_operations(bilan, monde["modele"])[i]

    client = auth_as(uid="coach-1")
    r = getattr(client, methode)(url, headers=_AUTH, **({"json": corps} if corps else {}))
    assert r.status_code == 403, f"{methode.upper()} {url} laisse passer le coach"
    assert r.json()["code"] == "athlete_hors_perimetre"


def test_le_KINÉ_qui_suit_l_athlète_accède(auth_as, monde):
    assert auth_as(uid="kine-1").get("/athletes/a1/bilans", headers=_AUTH).status_code == 200


def test_l_ATHLÈTE_accède_à_son_propre_bilan(auth_as, monde):
    assert auth_as(uid="uid-1").get("/athletes/a1/bilans", headers=_AUTH).status_code == 200


def test_un_QUIDAM_est_refusé(auth_as, monde):
    assert auth_as(uid="intrus").get("/athletes/a1/bilans", headers=_AUTH).status_code == 403


def test_un_KINÉ_qui_ne_suit_PAS_cet_athlète_est_refusé(auth_as, monde):
    """⚠️ C'EST LE LIEN QUI OUVRE, PAS LE RÔLE. Un kiné en règle n'a rigoureusement
    rien sur un athlète qu'il ne suit pas — la règle posée le 18/08, et elle vaut
    d'autant plus sur du médical."""
    monde["pg"].execute(text("INSERT INTO users (uid, email) VALUES ('kine-2','k2@x.fr')"))
    monde["pg"].execute(text("INSERT INTO kines (uid) VALUES ('kine-2')"))
    assert auth_as(uid="kine-2").get("/athletes/a1/bilans", headers=_AUTH).status_code == 403


# --------------------------------------------------------------------------- #
# L'INSTANTANÉ — la décision qui protège les données (§3.1)
# --------------------------------------------------------------------------- #

def test_MODIFIER_LE_MODÈLE_NE_TOUCHE_PAS_UN_BILAN_OUVERT(auth_as, monde):
    """⚠️ LA SPEC CENTRALE DU DOMAINE.

    La kiné fait passer le grip de 15 à 20 kg — geste parfaitement légitime, elle
    a changé de disque. SANS l'instantané, les résultats déjà enregistrés se
    mettraient à dire autre chose : aucune alerte, aucune trace, juste une courbe
    devenue fausse. Et le jour où quelqu'un s'en apercevrait, il n'y aurait plus
    aucun moyen de savoir sous quelle charge les anciennes valeurs ont été prises.

    C'est ce test qui autorise tout le reste : parce qu'il tient, la kiné peut
    éditer ses modèles librement."""
    client = auth_as(uid="kine-1")
    bilan = _creer(client, monde)
    avant = _resultat(bilan, "Grip")
    assert avant["chargeKg"] == 15 and avant["bilateral"] is True

    monde["pg"].execute(text(
        "UPDATE bilan_tests SET charge_kg = 20, libelle = 'Grip pince', "
        "bilateral = false, mesure = 'reps' WHERE id = CAST(:t AS uuid)"),
        {"t": monde["tests"]["grip"]})

    relu = client.get(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH).json()
    apres = _resultat(relu, "Grip")
    assert apres["chargeKg"] == 15, "la charge du bilan a suivi le modèle"
    assert apres["bilateral"] is True, "la latéralité du bilan a suivi le modèle"
    assert apres["mesure"] == "secondes", "l'unité du bilan a suivi le modèle"


def test_L_IMAGE_DU_TEST_SUIT_DANS_LE_BILAN(auth_as, monde, monkeypatch):
    """⚠️ LE MANQUE QUI SE VOYAIT À L'ÉCRAN (FRE-99). Une photo rattachée au test
    du modèle ne descendait pas dans le bilan — donc elle n'existait nulle part
    là où quelqu'un exécute le mouvement. La kiné compose une fois, l'athlète et
    le praticien lisent à chaque passage : c'est le bilan qui est l'écran utile.

    ⚠️ ET L'URL EST SIGNÉE, jamais le chemin — le seau est privé."""
    from app.kine import mediatheque
    monkeypatch.setattr(mediatheque, "url_signee",
                        lambda chemin, duree=0: f"https://signee.test/{chemin}")
    media = monde["pg"].execute(text(
        "INSERT INTO bilan_medias_demo (chemin, cree_par) "
        "VALUES ('demo/grip.png','kine-1') RETURNING id")).scalar()
    seconde = monde["pg"].execute(text(
        "INSERT INTO bilan_medias_demo (chemin, cree_par) "
        "VALUES ('demo/grip-fin.png','kine-1') RETURNING id")).scalar()
    _rattacher(monde, "grip", [media, seconde])

    bilan = _creer(auth_as(uid="kine-1"), monde)
    grip = _resultat(bilan, "Grip")
    # ⚠️ LES DEUX, ET DANS L'ORDRE. Un mouvement se montre en plusieurs photos —
    # départ, arrivée — et l'ordre est ce qui les rend lisibles.
    assert [m["id"] for m in grip["medias"]] == [str(media), str(seconde)]
    assert grip["medias"][0]["url"] == "https://signee.test/demo/grip.png"

    # Les autres tests n'ont pas d'image, et le disent sans bruit : la très
    # grande majorité des tests vaut par son protocole écrit.
    assert _resultat(bilan, "Érecteur du rachis")["medias"] == []


def test_CHANGER_L_IMAGE_DU_MODÈLE_NE_TOUCHE_PAS_UN_BILAN_OUVERT(auth_as, monde,
                                                                 monkeypatch):
    """⚠️ L'IMAGE OBÉIT À L'INSTANTANÉ, COMME LE PROTOCOLE ÉCRIT. C'est le choix
    qui a été fait plutôt qu'une jointure vers le test : une image est une
    CONSIGNE, et un bilan passé qui montrerait l'illustration d'aujourd'hui à
    côté du texte d'hier laisserait les deux se contredire en silence.

    Ce test est le seul endroit où ce choix est gardé — sans lui, remplacer la
    copie par un `JOIN` sur `bilan_tests` passerait toutes les autres specs."""
    from app.kine import mediatheque
    monkeypatch.setattr(mediatheque, "url_signee",
                        lambda chemin, duree=0: f"https://signee.test/{chemin}")
    ancienne = monde["pg"].execute(text(
        "INSERT INTO bilan_medias_demo (chemin, cree_par) "
        "VALUES ('demo/avant.png','kine-1') RETURNING id")).scalar()
    _rattacher(monde, "grip", [ancienne])

    client = auth_as(uid="kine-1")
    bilan = _creer(client, monde)

    # La kiné refait la photo — geste légitime, elle a changé de prise de vue.
    nouvelle = monde["pg"].execute(text(
        "INSERT INTO bilan_medias_demo (chemin, cree_par) "
        "VALUES ('demo/apres.png','kine-1') RETURNING id")).scalar()
    _rattacher(monde, "grip", [nouvelle])

    relu = client.get(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH).json()
    assert [m["id"] for m in _resultat(relu, "Grip")["medias"]] == [str(ancienne)], \
        "l'image du bilan a suivi le modèle"


def test_sans_stockage_le_bilan_se_lit_QUAND_MÊME(auth_as, monde, monkeypatch):
    """⚠️ UNE VIGNETTE MANQUANTE NE DOIT PAS EMPORTER UN DOSSIER MÉDICAL. Le jour
    où la clé Scaleway expirera (FRE-104), lire un bilan doit continuer à
    marcher — sans les images. Laisser remonter l'erreur ferait tomber la
    réponse ENTIÈRE pour une illustration."""
    from app.kine import mediatheque

    def _indisponible(*_a, **_k):
        raise mediatheque.MediathequeIndisponible("pas de clé")

    monkeypatch.setattr(mediatheque, "url_signee", _indisponible)
    media = monde["pg"].execute(text(
        "INSERT INTO bilan_medias_demo (chemin, cree_par) "
        "VALUES ('demo/grip.png','kine-1') RETURNING id")).scalar()
    _rattacher(monde, "grip", [media])

    bilan = _creer(auth_as(uid="kine-1"), monde)
    grip = _resultat(bilan, "Grip")
    # L'identité reste — c'est l'ADRESSE qui manque, pas le rattachement.
    assert [m["id"] for m in grip["medias"]] == [str(media)]
    assert grip["medias"][0]["url"] is None


def test_un_test_AJOUTÉ_au_modèle_n_entre_pas_dans_un_bilan_ouvert(auth_as, monde):
    """Le pendant : le bilan est une COPIE, pas une vue. Un test ajouté après coup
    ferait autrement passer un bilan complet à incomplet, sans que l'athlète ait
    rien fait — et le ferait échouer à se finaliser."""
    client = auth_as(uid="kine-1")
    bilan = _creer(client, monde)
    assert bilan["testsTotal"] == 3

    monde["pg"].execute(text(
        "INSERT INTO bilan_tests (rubrique_id, libelle, ordre) "
        "VALUES (CAST(:r AS uuid), 'Nouveau test', 9)"), {"r": monde["rubrique"]})

    relu = client.get(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH).json()
    assert relu["testsTotal"] == 3, "un test ajouté après coup s'est invité"


def test_un_test_RETIRÉ_du_modèle_n_entre_pas_dans_les_NOUVEAUX_bilans(auth_as, monde):
    """Le retrait doux fait son travail dans l'autre sens : il agit sur les futurs
    bilans, jamais sur les anciens (§3.2)."""
    client = auth_as(uid="kine-1")
    ancien = _creer(client, monde, date="2026-01-10")
    assert ancien["testsTotal"] == 3
    # Un bilan passé porte du contenu : vierge, il serait rouvert.
    _ecrire(client, ancien, _resultat(ancien, "Grip")["id"], ressenti="ras")

    monde["pg"].execute(text(
        "UPDATE bilan_tests SET retire = true WHERE id = CAST(:t AS uuid)"),
        {"t": monde["tests"]["mobilite"]})

    nouveau = _creer(client, monde, date="2026-08-21")
    assert nouveau["testsTotal"] == 2, "le test retiré est encore proposé"
    relu = client.get(f"/athletes/a1/bilans/{ancien['id']}", headers=_AUTH).json()
    assert relu["testsTotal"] == 3, "le retrait a amputé un bilan déjà passé"


def test_le_NOM_DU_MODÈLE_est_recopié_dans_le_bilan(auth_as, monde):
    """Le modèle peut être renommé ou supprimé ; le bilan doit rester
    intelligible seul — « Bilan complet du 12/09 », pas « bilan sans nom »."""
    client = auth_as(uid="kine-1")
    bilan = _creer(client, monde)
    assert bilan["modeleNom"] == "Bilan test"
    monde["pg"].execute(text("UPDATE bilan_modeles SET nom = 'Renommé' "
                             "WHERE id = CAST(:m AS uuid)"), {"m": monde["modele"]})
    relu = client.get(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH).json()
    assert relu["modeleNom"] == "Bilan test"


# --------------------------------------------------------------------------- #
# Le cycle de vie
# --------------------------------------------------------------------------- #

def test_UNE_RÉPONSE_PEUPLÉE_porte_TOUS_ses_champs(auth_as, monde):
    """⚠️ `response_model` FILTRE : un champ non déclaré disparaît en SILENCE. Cette
    spec fige l'ensemble EXACT des clés plutôt que de le supposer — leçon de FRE-70."""
    client = auth_as(uid="kine-1")
    cree = _creer(client, monde)
    assert set(cree) == {"id", "date", "statut", "kineUid", "modeleNom",
                         "testsRenseignes", "testsTotal", "antecedents", "notes",
                         "resultats", "creeLe", "modifieLe",
                         # La part du kiné (FRE-97) : l'appelant est kine-1.
                         "objectifKine", "objectifEcheance"}
    assert cree["statut"] == "en_cours"
    assert cree["testsTotal"] == 3 and cree["testsRenseignes"] == 0
    assert cree["kineUid"] == "kine-1", "le kiné qui l'a conduit est enregistré"

    assert set(cree["resultats"][0]) == {
        "id", "testId", "testLibelle", "rubriqueLibelle", "protocole", "vues",
        "cible", "mesure", "bilateral", "ordre", "ressenti", "detail",
        "mesureGauche", "mesureDroite", "chargeKg", "materiel",
        # Ce que le test recherche (instantané), le côté de la gêne, et les
        # vidéos de l'athlète.
        "recherche", "cote", "videos",
        # Les images de démonstration (FRE-99) — figées avec le reste de
        # l'instantané, et en LISTE : un mouvement se montre en plusieurs photos.
        "medias",
        "commentaireKine"}


def test_la_LISTE_ne_porte_PAS_les_antécédents(auth_as, monde):
    """⚠️ LE PÉRIMÈTRE MÉDICAL SE GARDE ÉTROIT JUSQUE DANS LES CHARGES UTILES. Une
    liste s'affiche en entier ; y mettre l'historique médical le ferait transiter à
    chaque ouverture d'écran pour n'être lu qu'en ouvrant un bilan."""
    client = auth_as(uid="kine-1")
    _creer(client, monde, antecedents="entorse 2024")
    ligne = client.get("/athletes/a1/bilans", headers=_AUTH).json()[0]
    assert "antecedents" not in ligne


def test_un_bilan_rempli_par_l_ATHLÈTE_n_a_pas_de_kineUid(auth_as, monde):
    """Le champ dit qui a CONDUIT le bilan, pas qui suit l'athlète."""
    assert _creer(auth_as(uid="uid-1"), monde)["kineUid"] is None


def test_les_ANTÉCÉDENTS_se_pre_remplissent_depuis_le_précédent(auth_as, monde):
    """⚠️ §3.7 — ET C'EST LA RAISON POUR LAQUELLE L'HISTORIQUE MÉDICAL NE VIT PAS
    SUR `athletes`. Chaque bilan garde l'instantané de ce qui était connu À SA
    DATE, plus honnête qu'un champ unique écrasé : on peut relire ce qu'on savait
    alors. Le report évite de tout ressaisir ; l'athlète corrige."""
    client = auth_as(uid="kine-1")
    premier = _creer(client, monde, date="2026-01-10", antecedents="entorse cheville 2024")
    _ecrire(client, premier, _resultat(premier, "Grip")["id"], ressenti="ras")
    second = _creer(client, monde, date="2026-08-21")

    assert second["id"] != premier["id"]

    assert second["antecedents"] == "entorse cheville 2024"
    assert client.get(f"/athletes/a1/bilans/{premier['id']}", headers=_AUTH).json()[
        "antecedents"] == "entorse cheville 2024"


def test_des_antécédents_FOURNIS_l_emportent_sur_le_report(auth_as, monde):
    client = auth_as(uid="kine-1")
    premier = _creer(client, monde, date="2026-01-10", antecedents="ancien")
    _ecrire(client, premier, _resultat(premier, "Grip")["id"], ressenti="ras")
    second = _creer(client, monde, date="2026-08-21", antecedents="corrigé par l'athlète")
    assert second["id"] != premier["id"]
    assert second["antecedents"] == "corrigé par l'athlète"


def test_un_second_NOUVEAU_BILAN_sur_un_bilan_VIERGE_rend_le_MÊME(auth_as, monde):
    """⚠️ UN CLIC NE DOIT PAS EMPILER DES DOSSIERS MÉDICAUX VIDES. « Nouveau bilan »
    crée au premier clic : revenir sur l'écran et recliquer en ouvrait un second,
    vide, daté du jour. Tant que le précédent n'a rien reçu, c'est lui qu'on rouvre
    — à la date demandée."""
    client = auth_as(uid="uid-1")
    premier = _creer(client, monde, date="2026-08-20")
    second = _creer(client, monde, date="2026-08-21")

    assert second["id"] == premier["id"], "un second bilan vide a été créé"
    assert second["date"] == "2026-08-21"
    assert len(client.get("/athletes/a1/bilans", headers=_AUTH).json()) == 1


@pytest.mark.parametrize("trace", ["ressenti", "notes", "commentaire_kine", "video"])
def test_un_bilan_qui_porte_QUELQUE_CHOSE_n_est_pas_repris(auth_as, monde, trace):
    """Le pendant : dès qu'un humain y a laissé une trace — fût-ce une note, un
    commentaire du kiné ou une vidéo, que le compteur ne voit pas —, le bilan est
    un travail en cours, et « Nouveau bilan » en ouvre bien un nouveau."""
    client = auth_as(uid="kine-1")
    premier = _creer(client, monde, date="2026-08-20")
    rid = _resultat(premier, "Grip")["id"]
    if trace == "ressenti":
        _ecrire(client, premier, rid, ressenti="ras")
    elif trace == "notes":
        client.patch(f"/athletes/a1/bilans/{premier['id']}", headers=_AUTH,
                     json={"notes": "à reprendre"})
    elif trace == "commentaire_kine":
        _ecrire(client, premier, rid, commentaireKine="surveiller")
    else:
        monde["pg"].execute(text(
            "INSERT INTO bilan_resultat_videos (resultat_id, vue, chemin, content_type, "
            "cree_par) VALUES (CAST(:r AS uuid), 'face', 'v/1.mp4', 'video/mp4', "
            "'uid-1')"), {"r": rid})

    second = _creer(client, monde, date="2026-08-21")
    assert second["id"] != premier["id"], f"un bilan portant {trace} a été repris"


def test_un_bilan_vierge_d_un_AUTRE_modèle_n_est_pas_repris(auth_as, monde):
    """Le bilan rouvert doit être celui qu'on demande : un autre modèle porte
    d'autres tests."""
    autre = monde["pg"].execute(text(
        "INSERT INTO bilan_modeles (nom) VALUES ('Autre') RETURNING id")).scalar()
    rub = monde["pg"].execute(text(
        "INSERT INTO bilan_rubriques (modele_id, libelle, ordre) "
        "VALUES (:m, 'R', 0) RETURNING id"), {"m": autre}).scalar()
    monde["pg"].execute(text(
        "INSERT INTO bilan_tests (rubrique_id, libelle, ordre) VALUES (:r, 'T', 0)"),
        {"r": rub})
    client = auth_as(uid="kine-1")
    premier = _creer(client, monde)
    second = _creer(client, monde, modeleId=str(autre))
    assert second["id"] != premier["id"]


def test_un_modèle_VIDE_est_refusé(auth_as, monde):
    """⚠️ UN BILAN SANS TEST SE FINALISERAIT AUSSITÔT (0 sur 0) et entrerait dans
    les comparaisons en n'y apportant rien — un point sur une courbe qui ne mesure
    rien. Et la transaction est annulée : aucun bilan fantôme ne subsiste."""
    vide = monde["pg"].execute(text(
        "INSERT INTO bilan_modeles (nom) VALUES ('Vide') RETURNING id")).scalar()
    client = auth_as(uid="kine-1")
    r = client.post("/athletes/a1/bilans", headers=_AUTH,
                    json={"date": "2026-08-21", "modeleId": str(vide)})
    assert r.status_code == 409 and r.json()["code"] == "modele_vide"
    assert client.get("/athletes/a1/bilans", headers=_AUTH).json() == []


def test_un_modèle_INCONNU_rend_404(auth_as, monde):
    r = auth_as(uid="kine-1").post("/athletes/a1/bilans", headers=_AUTH, json={
        "date": "2026-08-21", "modeleId": "11111111-2222-3333-4444-555555555555"})
    assert r.status_code == 404 and r.json()["code"] == "modele_introuvable"


def test_les_modèles_ARCHIVÉS_ne_sont_pas_proposés(auth_as, monde):
    client = auth_as(uid="kine-1")
    assert len(client.get("/athletes/a1/bilans/modeles", headers=_AUTH).json()["modeles"]) == 1
    monde["pg"].execute(text("UPDATE bilan_modeles SET archive = true "
                             "WHERE id = CAST(:m AS uuid)"), {"m": monde["modele"]})
    assert client.get("/athletes/a1/bilans/modeles", headers=_AUTH).json()["modeles"] == []


# --------------------------------------------------------------------------- #
# La saisie d'un résultat
# --------------------------------------------------------------------------- #

def test_la_saisie_est_IDEMPOTENTE(auth_as, monde):
    """⚠️ APPELÉE À CHAQUE FRAPPE. La ligne existe depuis la création du bilan :
    on la met à jour, on ne l'accumule pas."""
    client = auth_as(uid="kine-1")
    bilan = _creer(client, monde)
    rid = _resultat(bilan, "Grip")["id"]
    for valeur in (30, 42, 45):
        r = client.patch(f"/athletes/a1/bilans/{bilan['id']}/resultats/{rid}",
                         headers=_AUTH, json={"mesureGauche": valeur})
        assert r.status_code == 200
        assert r.json()["testsRenseignes"] == 1, "un seul résultat, réécrit"
    relu = client.get(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH).json()
    assert _resultat(relu, "Grip")["mesureGauche"] == 45


def test_NULL_et_ZÉRO_traversent_l_API_sans_se_confondre(auth_as, monde):
    """⚠️ LA DISTINCTION EST CLINIQUE, et elle doit survivre à la sérialisation.

      None = test NON RÉALISÉ (matériel absent, douleur qui l'empêche) ;
      0    = test réalisé, échec complet.

    Un `or 0` quelque part dans la chaîne les replierait l'un sur l'autre, et un
    test sauté creuserait la courbe exactement comme une régression."""
    client = auth_as(uid="kine-1")
    bilan = _creer(client, monde)
    rid = _resultat(bilan, "Grip")["id"]
    client.patch(f"/athletes/a1/bilans/{bilan['id']}/resultats/{rid}", headers=_AUTH,
                 json={"mesureGauche": 0, "mesureDroite": None})
    relu = client.get(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH).json()
    res = _resultat(relu, "Grip")
    assert res["mesureGauche"] == 0, "un échec complet reste un ZÉRO"
    assert res["mesureDroite"] is None, "un test non réalisé reste ABSENT"


def test_un_RÉSULTAT_INCONNU_est_introuvable(auth_as, monde):
    """La ligne appartient au bilan : un identifiant venu d'ailleurs n'ouvre rien."""
    client = auth_as(uid="kine-1")
    bilan = _creer(client, monde)
    r = client.patch(
        f"/athletes/a1/bilans/{bilan['id']}/resultats/11111111-2222-3333-4444-555555555555",
        headers=_AUTH, json={"mesureGauche": 30})
    assert r.status_code == 404 and r.json()["code"] == "resultat_introuvable"


def test_un_test_de_TRONC_refuse_une_mesure_DROITE(auth_as, monde):
    """⚠️ §3.5 — LE DÉFAUT VENU DU FORMULAIRE, refermé côté écriture. Il posait la
    question « Droite/Gauche » sur des tests de TRONC ; l'accepter ici remplirait
    `mesure_droite` au hasard pour des années, et personne ne le verrait avant
    d'essayer de comparer.

    ⚠️ ET C'EST L'INSTANTANÉ QUI EN DÉCIDE, pas le modèle courant : si la kiné rend
    ce test bilatéral demain, les bilans ouverts aujourd'hui continuent de n'en
    accepter qu'une valeur — cohérent avec ce qui a été demandé à l'athlète."""
    client = auth_as(uid="kine-1")
    bilan = _creer(client, monde)
    rid = _resultat(bilan, "Érecteur du rachis")["id"]
    r = client.patch(f"/athletes/a1/bilans/{bilan['id']}/resultats/{rid}", headers=_AUTH,
                     json={"mesureGauche": 45, "mesureDroite": 40})
    assert r.status_code == 422 and r.json()["code"] == "test_non_bilateral"


def test_un_test_de_tronc_accepte_UNE_mesure(auth_as, monde):
    """Le pendant du précédent : la garde refuse le côté en trop, pas le test."""
    client = auth_as(uid="kine-1")
    bilan = _creer(client, monde)
    rid = _resultat(bilan, "Érecteur du rachis")["id"]
    r = client.patch(f"/athletes/a1/bilans/{bilan['id']}/resultats/{rid}", headers=_AUTH,
                     json={"mesureGauche": 45})
    assert r.status_code == 200


def test_un_test_SANS_MESURE_refuse_un_nombre(auth_as, monde):
    """⚠️ UNE VALEUR QU'AUCUN ÉCRAN N'AFFICHE EST UNE VALEUR JAMAIS CORRIGÉE. Les
    tests de mobilité ne portent qu'un ressenti : y accepter un nombre le
    laisserait dormir en base, invisible et faux."""
    client = auth_as(uid="kine-1")
    bilan = _creer(client, monde)
    rid = _resultat(bilan, "Épaule — flexion")["id"]
    r = client.patch(f"/athletes/a1/bilans/{bilan['id']}/resultats/{rid}", headers=_AUTH,
                     json={"mesureGauche": 12})
    assert r.status_code == 422 and r.json()["code"] == "test_sans_mesure"


def test_la_CHARGE_réellement_utilisée_s_enregistre(auth_as, monde):
    """⚠️ PARCE QUE LA RÉALITÉ DÉVIE. Le protocole du grip dit 15 kg ; la salle n'a
    qu'un disque de 12. Enregistrer sous « 15 kg » serait un mensonge silencieux,
    et la comparaison le propagerait."""
    client = auth_as(uid="kine-1")
    bilan = _creer(client, monde)
    rid = _resultat(bilan, "Grip")["id"]
    client.patch(f"/athletes/a1/bilans/{bilan['id']}/resultats/{rid}", headers=_AUTH,
                 json={"mesureGauche": 40, "chargeKg": 12})
    relu = client.get(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH).json()
    assert _resultat(relu, "Grip")["chargeKg"] == 12


def test_un_test_VIDÉ_ne_compte_plus_comme_renseigné(auth_as, monde):
    """⚠️ « RENSEIGNÉ » N'EST PAS « A UNE LIGNE ». Toutes les lignes existent dès la
    création (la copie du modèle) : compter les lignes donnerait 3 sur 3 sur un
    bilan vierge. Et « 12 sur 32 » est le chiffre sur lequel on décide de reprendre
    ou de finaliser — un compteur faux vaut moins qu'aucun compteur."""
    client = auth_as(uid="kine-1")
    bilan = _creer(client, monde)
    rid = _resultat(bilan, "Grip")["id"]

    pose = client.patch(f"/athletes/a1/bilans/{bilan['id']}/resultats/{rid}",
                        headers=_AUTH, json={"ressenti": "ras"})
    assert pose.json()["testsRenseignes"] == 1

    vide = client.patch(f"/athletes/a1/bilans/{bilan['id']}/resultats/{rid}",
                        headers=_AUTH, json={"ressenti": None})
    assert vide.json()["testsRenseignes"] == 0, "un test vidé compte encore"


def test_la_CHARGE_SEULE_ne_compte_PAS_comme_renseigné(auth_as, monde):
    """⚠️ ELLE EST PRÉ-REMPLIE PAR LA COPIE DU MODÈLE. La compter ferait démarrer
    tout bilan à « 2 sur 3 » sans que personne n'ait rien fait — le compteur
    dirait le contenu du modèle, pas le travail de l'athlète."""
    client = auth_as(uid="kine-1")
    bilan = _creer(client, monde)
    rid = _resultat(bilan, "Grip")["id"]
    r = client.patch(f"/athletes/a1/bilans/{bilan['id']}/resultats/{rid}",
                     headers=_AUTH, json={"chargeKg": 12})
    assert r.json()["testsRenseignes"] == 0


def test_n_IMPORTE_QUEL_champ_de_saisie_suffit_à_compter(auth_as, monde):
    """Ce n'est pas le ressenti qui décide, c'est la présence de QUELQUE CHOSE
    qu'un humain a saisi. Un test dont on n'a noté qu'un commentaire est un test
    sur lequel on est passé."""
    client = auth_as(uid="kine-1")
    bilan = _creer(client, monde)
    rid = _resultat(bilan, "Grip")["id"]
    for i, corps in enumerate([
        {"detail": "genou qui claque"},
        {"mesureGauche": 0},          # ⚠️ ZÉRO COMPTE : c'est un échec constaté.
        {"ressenti": "gene"},
    ], start=1):
        r = client.patch(f"/athletes/a1/bilans/{bilan['id']}/resultats/{rid}",
                         headers=_AUTH, json=corps)
        assert r.json()["testsRenseignes"] == 1, f"cas {i} : {corps}"


# --------------------------------------------------------------------------- #
# LA PART DU KINÉ (FRE-97) — son commentaire par test, son objectif daté
# --------------------------------------------------------------------------- #

_PART_BILAN = {"objectifKine", "objectifEcheance"}


# --------------------------------------------------------------------------- #
# LE CÔTÉ D'UNE GÊNE OU D'UNE DOULEUR
#
# Un côté, les deux, ou rien de dit — trois états distincts : « les deux »
# s'écrit. Le côté n'existe que sous une gêne ou une douleur, et il part avec
# elles.
# --------------------------------------------------------------------------- #

def _ecrire(client, bilan, rid, **corps):
    return client.patch(f"/athletes/a1/bilans/{bilan['id']}/resultats/{rid}",
                        headers=_AUTH, json=corps)


def _relu(client, bilan, rid) -> dict:
    relu = client.get(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH).json()
    return next(r for r in relu["resultats"] if r["id"] == rid)


def _cote_en_base(monde, rid):
    return monde["pg"].execute(text(
        "SELECT cote FROM bilan_resultats WHERE id = CAST(:r AS uuid)"), {"r": rid}).scalar()


@pytest.mark.parametrize("ressenti", ["gene", "douleur"])
@pytest.mark.parametrize("cote", ["gauche", "droite", "les_deux"])
def test_le_CÔTÉ_s_écrit_avec_la_gêne_ou_la_douleur(auth_as, monde, ressenti, cote):
    """Dans le MÊME envoi, sur un résultat encore vierge : la règle se juge sur le
    ressenti tel qu'il sera, pas sur celui d'avant."""
    client = auth_as(uid="uid-1")
    bilan = _creer(client, monde)
    rid = _resultat(bilan, "Grip")["id"]
    assert _ecrire(client, bilan, rid, ressenti=ressenti, cote=cote).status_code == 200
    relu = _relu(client, bilan, rid)
    assert (relu["ressenti"], relu["cote"]) == (ressenti, cote)


def test_le_côté_se_pose_APRÈS_le_ressenti(auth_as, monde):
    client = auth_as(uid="uid-1")
    bilan = _creer(client, monde)
    rid = _resultat(bilan, "Grip")["id"]
    assert _ecrire(client, bilan, rid, ressenti="gene").status_code == 200
    assert _relu(client, bilan, rid)["cote"] is None, "rien n'a été dit du côté"
    assert _ecrire(client, bilan, rid, cote="droite").status_code == 200
    assert _relu(client, bilan, rid)["cote"] == "droite"


@pytest.mark.parametrize("avant, corps", [
    (None, {"cote": "gauche"}),                       # aucun ressenti posé
    ("ras", {"cote": "gauche"}),                      # un RAS déjà posé
    ("douleur", {"ressenti": "ras", "cote": "gauche"}),   # le côté ET la sortie
    ("ras", {"cote": "les_deux"}),
    ("gene", {"ressenti": None, "cote": "droite"}),
])
def test_le_CÔTÉ_est_REFUSÉ_hors_gêne_et_douleur(auth_as, monde, avant, corps):
    """⚠️ Un côté sous un RAS ne s'afficherait nulle part, donc personne ne le
    corrigerait. Le refus est un 422 du routeur, pas la contrainte de la base qui
    tombe en 500 — et rien n'a bougé."""
    client = auth_as(uid="uid-1")
    bilan = _creer(client, monde)
    rid = _resultat(bilan, "Grip")["id"]
    if avant:
        assert _ecrire(client, bilan, rid, ressenti=avant).status_code == 200

    r = _ecrire(client, bilan, rid, **corps)
    assert r.status_code == 422, r.text[:200]
    assert r.json()["code"] == "cote_sans_gene_ni_douleur"
    relu = _relu(client, bilan, rid)
    assert (relu["ressenti"], relu["cote"]) == (avant, None)


@pytest.mark.parametrize("sortie", ["ras", None])
def test_le_ressenti_qui_QUITTE_la_douleur_EMPORTE_le_côté(auth_as, monde, sortie):
    """⚠️ La demi-règle à ne pas laisser passer : posé à l'écriture, oublié à la
    sortie. Un RAS qui garderait « gauche » porterait une donnée invisible."""
    client = auth_as(uid="uid-1")
    bilan = _creer(client, monde)
    rid = _resultat(bilan, "Grip")["id"]
    assert _ecrire(client, bilan, rid, ressenti="douleur", cote="gauche").status_code == 200
    assert _cote_en_base(monde, rid) == "gauche"

    r = _ecrire(client, bilan, rid, ressenti=sortie)
    assert r.status_code == 200, r.text[:200]
    assert _cote_en_base(monde, rid) is None
    assert _relu(client, bilan, rid)["ressenti"] == sortie


def test_passer_de_GÊNE_à_DOULEUR_garde_le_côté(auth_as, monde):
    client = auth_as(uid="uid-1")
    bilan = _creer(client, monde)
    rid = _resultat(bilan, "Grip")["id"]
    assert _ecrire(client, bilan, rid, ressenti="gene", cote="gauche").status_code == 200
    assert _ecrire(client, bilan, rid, ressenti="douleur").status_code == 200
    assert _relu(client, bilan, rid)["cote"] == "gauche"


def test_le_côté_se_RETIRE_seul_sans_toucher_au_ressenti(auth_as, monde):
    client = auth_as(uid="uid-1")
    bilan = _creer(client, monde)
    rid = _resultat(bilan, "Grip")["id"]
    assert _ecrire(client, bilan, rid, ressenti="douleur", cote="gauche").status_code == 200
    assert _ecrire(client, bilan, rid, cote=None).status_code == 200
    relu = _relu(client, bilan, rid)
    assert (relu["ressenti"], relu["cote"]) == ("douleur", None)


def test_un_autre_champ_ne_touche_PAS_au_côté(auth_as, monde):
    """Écrire un commentaire ne doit pas effacer le côté : l'effacement ne joue
    que si le RESSENTI est dans l'envoi."""
    client = auth_as(uid="uid-1")
    bilan = _creer(client, monde)
    rid = _resultat(bilan, "Grip")["id"]
    assert _ecrire(client, bilan, rid, ressenti="gene", cote="droite").status_code == 200
    assert _ecrire(client, bilan, rid, detail="en fin de série").status_code == 200
    assert _relu(client, bilan, rid)["cote"] == "droite"


def test_LES_DEUX_côtés_se_disent_et_ne_sont_pas_une_absence(auth_as, monde):
    """⚠️ Gauche et droite se cochent ensemble à l'écran. « Les deux » est une
    valeur À PART de « rien de dit » : passer de l'une à l'autre se voit en base."""
    client = auth_as(uid="uid-1")
    bilan = _creer(client, monde)
    rid = _resultat(bilan, "Grip")["id"]
    assert _ecrire(client, bilan, rid, ressenti="douleur", cote="les_deux").status_code == 200
    assert _cote_en_base(monde, rid) == "les_deux"
    assert _relu(client, bilan, rid)["cote"] == "les_deux"
    # Décocher un côté : il en reste un.
    assert _ecrire(client, bilan, rid, cote="droite").status_code == 200
    assert _cote_en_base(monde, rid) == "droite"
    # Et « les deux » part avec la douleur, comme un côté seul.
    assert _ecrire(client, bilan, rid, cote="les_deux").status_code == 200
    assert _ecrire(client, bilan, rid, ressenti="ras").status_code == 200
    assert _cote_en_base(monde, rid) is None


@pytest.mark.parametrize("cote", ["milieu", "", "Gauche", "gauche,droite"])
def test_un_côté_INCONNU_est_refusé(auth_as, monde, cote):
    client = auth_as(uid="uid-1")
    bilan = _creer(client, monde)
    rid = _resultat(bilan, "Grip")["id"]
    assert _ecrire(client, bilan, rid, ressenti="gene", cote=cote).status_code == 422
    assert _cote_en_base(monde, rid) is None


# --------------------------------------------------------------------------- #
# CE QUE LE TEST RECHERCHE — une consigne, donc figée avec le bilan
# --------------------------------------------------------------------------- #

def test_ce_que_le_test_RECHERCHE_est_figé_avec_le_bilan(auth_as, monde):
    """Comme le protocole : l'athlète le lit par son résultat (il n'a pas accès au
    catalogue), et une retouche du modèle ne réécrit pas un bilan ouvert."""
    pg, grip = monde["pg"], monde["tests"]["grip"]
    pg.execute(text("UPDATE bilan_tests SET recherche = 'la force de préhension' "
                    "WHERE id = CAST(:t AS uuid)"), {"t": grip})
    client = auth_as(uid="uid-1")
    bilan = _creer(client, monde)
    assert _resultat(bilan, "Grip")["recherche"] == "la force de préhension"
    assert _resultat(bilan, "Épaule — flexion")["recherche"] is None

    pg.execute(text("UPDATE bilan_tests SET recherche = 'autre chose' "
                    "WHERE id = CAST(:t AS uuid)"), {"t": grip})
    relu = client.get(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH).json()
    assert _resultat(relu, "Grip")["recherche"] == "la force de préhension"


def test_le_choix_d_un_modèle_ne_dit_PAS_combien_de_bilans_existent(auth_as, monde):
    """⚠️ L'athlète lit cette liste en ouvrant son bilan. `nbBilans` compte les
    bilans de TOUS les athlètes : il reste au catalogue de la kiné."""
    client = auth_as(uid="uid-1")
    _creer(client, monde)
    modeles = client.get("/athletes/a1/bilans/modeles", headers=_AUTH).json()["modeles"]
    assert set(modeles[0]) == {"id", "nom", "description", "archive", "nbTests"}


def _bilan_annote_par_le_kine(auth_as, monde) -> tuple[dict, str]:
    """Un bilan où le kiné a écrit TOUTE sa part. Rend (le bilan relu par lui,
    l'identifiant du résultat commenté).

    Les specs de fuite partent d'ici : une part restée vide ne prouverait rien,
    la clé absente et la clé nulle se ressemblant trop."""
    kine = auth_as(uid="kine-1")
    bilan = _creer(kine, monde)
    rid = _resultat(bilan, "Grip")["id"]
    r = kine.patch(f"/athletes/a1/bilans/{bilan['id']}/resultats/{rid}", headers=_AUTH,
                   json={"commentaireKine": "compense à droite, à revoir"})
    assert r.status_code == 200, r.text[:200]
    r = kine.patch(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH,
                   json={"objectifKine": "amélioration de l'amplitude articulaire",
                         "objectifEcheance": "2027-01-15"})
    assert r.status_code == 200, r.text[:200]
    return kine.get(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH).json(), rid


def test_le_KINÉ_écrit_et_relit_sa_part(auth_as, monde):
    relu, _ = _bilan_annote_par_le_kine(auth_as, monde)
    assert relu["objectifKine"] == "amélioration de l'amplitude articulaire"
    assert relu["objectifEcheance"] == "2027-01-15"
    assert _resultat(relu, "Grip")["commentaireKine"] == "compense à droite, à revoir"
    # Un test qu'il n'a pas commenté porte la clé quand même, à `null` : c'est sa
    # PRÉSENCE qui ouvre la zone à l'écran.
    assert _resultat(relu, "Érecteur du rachis")["commentaireKine"] is None


def test_l_ATHLÈTE_ne_reçoit_PAS_la_part_du_kiné(auth_as, monde):
    """⚠️ LA SPEC QUE LE TICKET PROMET. L'athlète lit son bilan en entier
    (`owner_or_kine`) ; l'observation du praticien n'en fait pas partie. Les clés
    sont ABSENTES, pas nulles : `null` voudrait dire « le kiné n'a rien écrit »,
    et l'écran ouvrirait une zone que le serveur refuse."""
    relu_par_le_kine, _ = _bilan_annote_par_le_kine(auth_as, monde)

    lu = auth_as(uid="uid-1").get(
        f"/athletes/a1/bilans/{relu_par_le_kine['id']}", headers=_AUTH).json()
    assert not (_PART_BILAN & set(lu)), "l'objectif du kiné sort pour l'athlète"
    for res in lu["resultats"]:
        assert "commentaireKine" not in res, "le commentaire du kiné sort pour l'athlète"
    # Et rien d'autre n'a disparu avec : c'est UNE part qu'on retire, pas le bilan.
    assert set(relu_par_le_kine) - set(lu) == _PART_BILAN
    assert _resultat(lu, "Grip")["testLibelle"] == "Grip"
    # Le texte lui-même ne voyage sous aucune autre clé.
    assert "compense à droite" not in str(lu) and "amplitude articulaire" not in str(lu)


def test_le_bilan_que_l_ATHLÈTE_ouvre_ne_porte_pas_la_part_du_kiné(auth_as, monde):
    """La SECONDE route qui rend un bilan entier : la création. Elle sort par le
    même filtre — sinon l'écran, qui s'ouvre sur cette réponse, montrerait la
    zone du kiné jusqu'au premier rechargement."""
    cree = _creer(auth_as(uid="uid-1"), monde)
    assert not (_PART_BILAN & set(cree))
    assert all("commentaireKine" not in res for res in cree["resultats"])


@pytest.mark.parametrize("corps", [
    {"commentaireKine": "écrit par l'athlète"},
    # Mêlé à un champ qui lui appartient : le refus porte sur le corps entier.
    {"ressenti": "ras", "commentaireKine": "écrit par l'athlète"},
    # Effacer est écrire.
    {"commentaireKine": None},
])
def test_l_ATHLÈTE_n_écrit_PAS_le_commentaire_du_kiné(auth_as, monde, corps):
    """⚠️ L'AUTRE MOITIÉ DE LA RÈGLE. Retirer le champ de la lecture sans fermer
    l'écriture laisserait l'athlète écraser, à l'aveugle, ce que le kiné a noté."""
    relu, rid = _bilan_annote_par_le_kine(auth_as, monde)

    r = auth_as(uid="uid-1").patch(
        f"/athletes/a1/bilans/{relu['id']}/resultats/{rid}", headers=_AUTH, json=corps)
    assert r.status_code == 403 and r.json()["code"] == "champs_reserves_au_kine", r.text[:200]
    assert "commentaireKine" in r.json()["detail"]

    # ⚠️ ET RIEN N'A BOUGÉ, ni le commentaire ni le champ qui l'accompagnait.
    apres = auth_as(uid="kine-1").get(
        f"/athletes/a1/bilans/{relu['id']}", headers=_AUTH).json()
    assert apres == relu


@pytest.mark.parametrize("corps", [
    {"objectifKine": "écrit par l'athlète"},
    {"objectifEcheance": "2030-01-01"},
    {"notes": "une note à moi", "objectifKine": None},
])
def test_l_ATHLÈTE_n_écrit_PAS_l_objectif_du_kiné(auth_as, monde, corps):
    relu, _ = _bilan_annote_par_le_kine(auth_as, monde)

    r = auth_as(uid="uid-1").patch(
        f"/athletes/a1/bilans/{relu['id']}", headers=_AUTH, json=corps)
    assert r.status_code == 403 and r.json()["code"] == "champs_reserves_au_kine", r.text[:200]

    apres = auth_as(uid="kine-1").get(
        f"/athletes/a1/bilans/{relu['id']}", headers=_AUTH).json()
    assert apres == relu


def test_l_ATHLÈTE_écrit_toujours_ce_qui_est_à_lui(auth_as, monde):
    """Le pendant : la garde refuse la part du kiné, pas l'athlète."""
    relu, rid = _bilan_annote_par_le_kine(auth_as, monde)
    athlete = auth_as(uid="uid-1")
    r = athlete.patch(f"/athletes/a1/bilans/{relu['id']}/resultats/{rid}", headers=_AUTH,
                      json={"ressenti": "gene", "detail": "à gauche j'ai mal là"})
    assert r.status_code == 200, r.text[:200]
    r = athlete.patch(f"/athletes/a1/bilans/{relu['id']}", headers=_AUTH,
                      json={"antecedents": "entorse 2024"})
    assert r.status_code == 200, r.text[:200]
    # Et son écriture n'a pas emporté le commentaire du kiné.
    apres = auth_as(uid="kine-1").get(
        f"/athletes/a1/bilans/{relu['id']}", headers=_AUTH).json()
    assert _resultat(apres, "Grip")["commentaireKine"] == "compense à droite, à revoir"
    assert _resultat(apres, "Grip")["detail"] == "à gauche j'ai mal là"


def test_le_COACH_qui_est_aussi_l_athlète_n_a_pas_la_part_du_kiné(auth_as, monde):
    """⚠️ LE RÔLE COMBINÉ, PREMIER SENS. `uid-1` devient le coach de sa propre
    fiche : il porte `{athlete, coach}`. Une règle écrite « a un lien de staff »
    — ou « n'est pas QUE l'athlète » — lui ouvrirait l'observation du kiné. C'est
    le lien `kine` qui ouvre, et lui seul."""
    relu, rid = _bilan_annote_par_le_kine(auth_as, monde)
    monde["pg"].execute(text("INSERT INTO coaches (uid) VALUES ('uid-1')"))
    monde["pg"].execute(text("UPDATE athletes SET coach_uid = 'uid-1' WHERE legacy_id = 'a1'"))

    client = auth_as(uid="uid-1")
    lu = client.get(f"/athletes/a1/bilans/{relu['id']}", headers=_AUTH).json()
    assert not (_PART_BILAN & set(lu))
    assert all("commentaireKine" not in res for res in lu["resultats"])
    r = client.patch(f"/athletes/a1/bilans/{relu['id']}/resultats/{rid}", headers=_AUTH,
                     json={"commentaireKine": "x"})
    assert r.status_code == 403 and r.json()["code"] == "champs_reserves_au_kine"


def test_le_KINÉ_qui_est_aussi_l_athlète_garde_sa_part(auth_as, monde):
    """⚠️ LE RÔLE COMBINÉ, SECOND SENS. `kine-1` devient l'athlète de la fiche
    qu'il suit : il porte `{athlete, kine}`. Une règle écrite « est-il
    l'athlète ? » lui retirerait ses propres commentaires."""
    relu, rid = _bilan_annote_par_le_kine(auth_as, monde)
    monde["pg"].execute(text("UPDATE athletes SET user_uid = 'kine-1' WHERE legacy_id = 'a1'"))

    client = auth_as(uid="kine-1")
    lu = client.get(f"/athletes/a1/bilans/{relu['id']}", headers=_AUTH).json()
    assert lu["objectifKine"] == "amélioration de l'amplitude articulaire"
    assert _resultat(lu, "Grip")["commentaireKine"] == "compense à droite, à revoir"
    r = client.patch(f"/athletes/a1/bilans/{relu['id']}/resultats/{rid}", headers=_AUTH,
                     json={"commentaireKine": "revu"})
    assert r.status_code == 200, r.text[:200]


def test_le_commentaire_du_kiné_SEUL_ne_compte_PAS_comme_renseigné(auth_as, monde):
    """⚠️ LE COMPTEUR EST LU PAR L'ATHLÈTE. « 1 sur 3 » sans rien de visible lui
    dirait que le kiné a écrit quelque chose sur un test — et l'écran, qui marque
    chaque test d'après ce qu'il reçoit, ne s'accorderait plus avec le total."""
    relu, _ = _bilan_annote_par_le_kine(auth_as, monde)
    assert relu["testsRenseignes"] == 0
    ligne = auth_as(uid="uid-1").get("/athletes/a1/bilans", headers=_AUTH).json()[0]
    assert ligne["testsRenseignes"] == 0


@pytest.mark.parametrize("vide", ["", "   ", None])
def test_une_part_VIDÉE_est_NULL_jamais_une_chaîne_vide(auth_as, monde, vide):
    """⚠️ `''` CONTRE NULL, à la frontière d'écriture. Un champ vidé à l'écran
    arrive `''`, ou des espaces : il se lit ensuite `None`, comme s'il n'avait
    jamais été écrit — et la colonne refuse le vide, elle ne le range pas."""
    relu, rid = _bilan_annote_par_le_kine(auth_as, monde)
    kine = auth_as(uid="kine-1")
    r = kine.patch(f"/athletes/a1/bilans/{relu['id']}/resultats/{rid}", headers=_AUTH,
                   json={"commentaireKine": vide})
    assert r.status_code == 200, r.text[:200]
    r = kine.patch(f"/athletes/a1/bilans/{relu['id']}", headers=_AUTH,
                   json={"objectifKine": vide})
    assert r.status_code == 200, r.text[:200]

    apres = kine.get(f"/athletes/a1/bilans/{relu['id']}", headers=_AUTH).json()
    assert apres["objectifKine"] is None
    assert _resultat(apres, "Grip")["commentaireKine"] is None
    en_base = monde["pg"].execute(text(
        "SELECT b.objectif_kine, r.commentaire_kine FROM bilans b "
        "JOIN bilan_resultats r ON r.bilan_id = b.id WHERE r.id = CAST(:r AS uuid)"),
        {"r": rid}).one()
    assert tuple(en_base) == (None, None)
    # L'échéance, elle, n'a pas été touchée : vider l'objectif n'est pas la vider.
    assert apres["objectifEcheance"] == "2027-01-15"


# --------------------------------------------------------------------------- #
# La finalisation — ce qui fige
# --------------------------------------------------------------------------- #

def _finaliser(client, bilan):
    for res in bilan["resultats"]:
        r = client.patch(f"/athletes/a1/bilans/{bilan['id']}/resultats/{res['id']}",
                         headers=_AUTH, json={"ressenti": "ras"})
        assert r.status_code == 200, r.text[:200]
    r = client.patch(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH,
                     json={"statut": "finalise"})
    assert r.status_code == 200 and r.json()["statut"] == "finalise", r.text[:200]


def test_un_bilan_INCOMPLET_ne_se_finalise_pas(auth_as, monde):
    """⚠️ UN BILAN PARTIEL FIGÉ EN RÉFÉRENCE FERAIT COMPARER DES TESTS À RIEN :
    l'évolution ne se lirait que sur ce qui a été fait deux fois, et un test
    manquant se confondrait avec un test qui n'existait pas encore.

    Le message DIT COMBIEN IL RESTE : un refus qui n'indique pas la sortie oblige
    à recompter soi-même."""
    client = auth_as(uid="kine-1")
    bilan = _creer(client, monde)
    rid = _resultat(bilan, "Grip")["id"]
    client.patch(f"/athletes/a1/bilans/{bilan['id']}/resultats/{rid}", headers=_AUTH,
                 json={"ressenti": "ras"})

    r = client.patch(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH,
                     json={"statut": "finalise"})
    assert r.status_code == 409 and r.json()["code"] == "bilan_incomplet"
    assert "2 tests" in r.json()["detail"], r.json()["detail"]


def test_un_test_qu_on_NE_PEUT_PAS_faire_compte_quand_même(auth_as, monde):
    """⚠️ CE QUI REND LA RÈGLE TENABLE. « Renseigné » n'est pas « mesuré » : un test
    impossible — GHD absent, douleur qui l'empêche — se marque d'un commentaire et
    compte, ses mesures restant à NULL.

    C'est même PLUS honnête que de le laisser vide : la base distingue « non
    réalisé » de « échec complet », mais seulement si quelqu'un a dit lequel des
    deux c'était. Sans cette porte, la règle pousserait à inventer des chiffres."""
    client = auth_as(uid="kine-1")
    bilan = _creer(client, monde)
    for res in bilan["resultats"]:
        corps = ({"detail": "pas de GHD à la salle"} if res["testLibelle"] == "Grip"
                 else {"ressenti": "ras"})
        client.patch(f"/athletes/a1/bilans/{bilan['id']}/resultats/{res['id']}",
                     headers=_AUTH, json=corps)

    r = client.patch(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH,
                     json={"statut": "finalise"})
    assert r.status_code == 200, r.text[:200]

    relu = client.get(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH).json()
    sans_ghd = _resultat(relu, "Grip")
    assert sans_ghd["mesureGauche"] is None and sans_ghd["detail"] == "pas de GHD à la salle"


def test_un_bilan_FINALISÉ_n_accepte_plus_de_résultat(auth_as, monde):
    """Il devient la référence comparable : le modifier ferait bouger, après coup,
    un point sur lequel une évolution a déjà été lue."""
    client = auth_as(uid="kine-1")
    bilan = _creer(client, monde)
    _finaliser(client, bilan)
    rid = _resultat(bilan, "Grip")["id"]
    r = client.patch(f"/athletes/a1/bilans/{bilan['id']}/resultats/{rid}", headers=_AUTH,
                     json={"mesureGauche": 99})
    assert r.status_code == 409 and r.json()["code"] == "bilan_deja_finalise"


def test_un_bilan_FINALISÉ_ne_se_ROUVRE_pas(auth_as, monde):
    """Une correction se fait par un NOUVEAU bilan — ce que ferait un praticien sur
    un dossier papier."""
    client = auth_as(uid="kine-1")
    bilan = _creer(client, monde)
    _finaliser(client, bilan)
    r = client.patch(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH,
                     json={"statut": "en_cours"})
    assert r.status_code == 409 and r.json()["code"] == "bilan_deja_finalise"


@pytest.mark.parametrize("uid", ["kine-1", "uid-1"])
@pytest.mark.parametrize("corps", [
    {"antecedents": "réécrits après coup"},
    {"notes": "réécrites après coup"},
    {"date": "2026-01-01"},
    # Refinaliser un bilan finalisé n'est pas un geste non plus.
    {"statut": "finalise"},
])
def test_un_bilan_FINALISÉ_ne_se_MODIFIE_plus(auth_as, monde, uid, corps):
    """⚠️ TROIS GARDES SUR QUATRE EXISTAIENT, ET C'EST CE QUI RENDAIT LE TROU
    INVISIBLE (FRE-132). Les résultats, la réouverture et la suppression étaient
    fermés ; la MÉTA — date, antécédents, notes — se réécrivait sans condition,
    par le kiné comme par l'athlète. Or c'est la date qui situe le point sur la
    courbe, et les antécédents sont la donnée la plus sensible du produit. Seul
    l'écran figeait (`views/bilan.tsx`), c'est-à-dire personne.

    Une correction se fait par un NOUVEAU bilan — la docstring de la route le
    disait déjà, sans le rendre vrai."""
    client = auth_as(uid="kine-1")
    bilan = _creer(client, monde)
    _finaliser(client, bilan)
    avant = client.get(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH).json()

    r = auth_as(uid=uid).patch(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH, json=corps)
    assert r.status_code == 409 and r.json()["code"] == "bilan_deja_finalise", r.text[:200]
    # ⚠️ ET RIEN N'A BOUGÉ — un refus qui aurait écrit avant de refuser serait pire.
    # Relu PAR LE KINÉ, comme `avant` : `auth_as` remplace le jeton de tous les
    # clients, et l'athlète ne reçoit pas le même bilan (la part du kiné).
    apres = auth_as(uid="kine-1").get(
        f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH).json()
    assert apres == avant


def test_un_corps_VIDE_sur_un_bilan_finalisé_passe(auth_as, monde):
    """Le seul PATCH qui n'écrit rien : il ne peut rien casser, et il rend la
    fiche telle qu'elle est."""
    client = auth_as(uid="kine-1")
    bilan = _creer(client, monde)
    _finaliser(client, bilan)
    r = client.patch(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH, json={})
    assert r.status_code == 200 and r.json()["statut"] == "finalise"


def test_un_bilan_FINALISÉ_ne_se_SUPPRIME_pas(auth_as, monde):
    """⚠️ UN BILAN FINALISÉ EST UNE MESURE DATÉE. L'effacer retire un point d'une
    courbe de santé — même prudence que le refus de nettoyer les charges réelles
    douteuses (FRE-75) : on ne remplace pas une donnée gênante par son absence."""
    client = auth_as(uid="kine-1")
    bilan = _creer(client, monde)
    _finaliser(client, bilan)
    r = client.delete(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH)
    assert r.status_code == 409 and r.json()["code"] == "bilan_deja_finalise"


def test_un_bilan_EN_COURS_se_supprime(auth_as, monde):
    """Le pendant : une saisie abandonnée n'a pas à encombrer la liste."""
    client = auth_as(uid="kine-1")
    bilan = _creer(client, monde)
    assert client.delete(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH).status_code == 200
    assert client.get("/athletes/a1/bilans", headers=_AUTH).json() == []


def test_les_notes_et_la_date_se_corrigent(auth_as, monde):
    client = auth_as(uid="kine-1")
    bilan = _creer(client, monde)
    r = client.patch(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH,
                     json={"notes": "reprise progressive", "date": "2026-08-20"})
    assert r.status_code == 200 and r.json()["date"] == "2026-08-20"
    assert client.get(f"/athletes/a1/bilans/{bilan['id']}", headers=_AUTH).json()[
        "notes"] == "reprise progressive"


def test_un_bilan_d_un_AUTRE_athlète_est_introuvable(auth_as, monde):
    """⚠️ LE BILAN EST CHERCHÉ SOUS SON ATHLÈTE, pas globalement. Sans la clause
    `athlete_id` dans la requête, connaître un uuid suffirait à lire le dossier
    médical de n'importe qui — l'autorisation porte sur le chemin, pas sur l'objet."""
    autre = "bbbbbbbb-2222-2222-2222-222222222222"
    monde["pg"].execute(text(
        "INSERT INTO athletes (id, legacy_id, coach_uid, kine_uid, first_name) "
        "VALUES (CAST(:a AS uuid),'a2','coach-1','kine-1','B')"), {"a": autre})
    client = auth_as(uid="kine-1")
    b = client.post("/athletes/a2/bilans", headers=_AUTH,
                    json={"date": "2026-08-21", "modeleId": monde["modele"]}).json()["id"]
    r = client.get(f"/athletes/a1/bilans/{b}", headers=_AUTH)
    assert r.status_code == 404 and r.json()["code"] == "bilan_introuvable"


def test_un_athlète_inconnu_rend_404(auth_as, monde):
    assert auth_as(uid="kine-1").get("/athletes/zzz/bilans", headers=_AUTH).status_code == 404
