"""L'écart entre la semaine qui existe et celle qu'une trame retouchée génère."""

from __future__ import annotations

from app.entrainement.ecart_semaine import apparier, ecart
from app.entrainement.generation_semaine import generer_semaine
from tests.cas_du_23_novembre import base_apres, base_avant, ligne, semaine_existante


def _seance(nom: str, *lignes: dict, ident: str = "s") -> dict:
    return {"id": f"{ident}-{nom}", "name": nom,
            "exercises": [{**l, "id": f"{ident}-{nom}-{i}"} for i, l in enumerate(lignes)]}


def _voulue(nom: str, *lignes: dict) -> dict:
    return {"name": nom, "exercises": list(lignes)}


def _noms(lignes) -> list[str]:
    return sorted(f"{l['name']} {'+'.join(l['variant'])}".strip() for l in lignes)


def test_le_cas_du_23_novembre():
    """6 créées, 2 retirées, 3 déplacées, 5 réécrites — et rien d'autre."""
    actuelles = semaine_existante(base_avant())
    voulues = generer_semaine(base_apres())["sessions"]
    appariement = apparier(actuelles, voulues)
    lignes = [(s.voulue["name"], l) for s in appariement.seances for l in s.lignes]

    assert _noms(l.voulue for _, l in lignes if l.actuelle is None) == [
        "HORIZONTAL ROW", "HORIZONTAL ROW", "PULLOVER", "SCAPULAR FLY", "SCAPULAR FLY", "SHRUG ORIENTAL"]
    assert _noms(l for _, _, l in appariement.en_trop) == ["PECTORAL FLY", "SQUAT COMP"]
    assert sorted((seance, l.venue_de, l.voulue["tier"]) for seance, l in lignes if l.venue_de) == [
        ("Jeudi", "Vendredi", 2), ("Lundi", "Jeudi", 1), ("Vendredi", "Lundi", 3)]
    assert sorted((l.voulue["name"], l.champs) for _, l in lignes if l.actuelle is not None and l.champs) == [
        ("BACK EXTENSION", ("rest",)),
        ("BACK EXTENSION", ("rest",)),
        ("CABLE ILIAC ROW", ("rest",)),
        ("HIP ADDUCTION", ("rest",)),
        ("PUSH UPS", ("reps", "rest", "groupKind", "groupId")),
    ]
    assert not appariement.seances_en_trop
    assert all(s.actuelle is not None for s in appariement.seances)


def test_une_ligne_deplacee_garde_son_identite():
    """Les DIPS qui changent de jour sont les MÊMES lignes : l'écriture les déplacera."""
    actuelles = semaine_existante(base_avant())
    lundi, _, jeudi, _ = actuelles
    dips_du_jeudi = next(l for l in jeudi["exercises"] if l["name"] == "DIPS")
    appariement = apparier(actuelles, generer_semaine(base_apres())["sessions"])
    dips_du_lundi = next(l for l in appariement.seances[0].lignes if l.voulue["name"] == "DIPS")
    assert dips_du_lundi.actuelle is dips_du_jeudi
    assert dips_du_lundi.champs == ()
    assert appariement.seances[0].actuelle is lundi


def test_retirer_la_premiere_de_deux_lignes_de_meme_cle():
    """La rescapée reste elle-même : c'est la première qui part, pas une réécriture."""
    premiere = ligne("PULL UP", ("FREE",), tier=1, sets="1", reps="7", weight="20")
    seconde = ligne("PULL UP", ("FREE",), tier=1, sets="1", reps="6", weight="25")
    actuelles = [_seance("Lundi", premiere, seconde)]
    appariement = apparier(actuelles, [_voulue("Lundi", dict(seconde))])
    (gardee,) = appariement.seances[0].lignes
    assert gardee.actuelle is actuelles[0]["exercises"][1]
    assert gardee.champs == ()
    assert [l["reps"] for _, _, l in appariement.en_trop] == ["7"]


def test_un_exercice_ajoute_un_jour_ne_vient_pas_d_un_autre():
    """Présent vendredi, ajouté mardi : mardi est une création, vendredi ne bouge pas."""
    rowing = ligne("HORIZONTAL ROW", sets="3", reps="8-10")
    actuelles = [_seance("Mardi"), _seance("Vendredi", rowing)]
    appariement = apparier(actuelles, [_voulue("Mardi", dict(rowing)), _voulue("Vendredi", dict(rowing))])
    mardi, vendredi = appariement.seances
    assert mardi.lignes[0].actuelle is None
    assert vendredi.lignes[0].actuelle is actuelles[1]["exercises"][0]
    assert vendredi.lignes[0].venue_de is None
    assert not appariement.en_trop


def test_un_groupe_decale_n_est_pas_un_groupe_change():
    """Une ligne ajoutée AU-DESSUS d'un bi-set change son étiquette, pas ses membres."""
    actuelles = semaine_existante(base_avant())
    apres = base_avant()
    apres["accessories"].insert(4, ligne("LEG RAISE", day="J5", sets="3", reps="10"))
    vendredi = apparier(actuelles, generer_semaine(apres)["sessions"]).seances[3]
    dos = [l for l in vendredi.lignes if l.voulue["name"] == "BACK EXTENSION"]
    assert [l.voulue["groupId"] != l.actuelle["groupId"] for l in dos] == [True, True]
    assert [l.champs for l in dos] == [(), ()]


def test_la_meme_semaine_ne_change_rien():
    actuelles = semaine_existante(base_avant())
    rendu = ecart(actuelles, generer_semaine(base_avant())["sessions"])
    assert rendu["changed"] is False
    assert all(not l["added"] and not l["movedFrom"] and not l["fields"]
               for s in rendu["sessions"] for l in s["lines"])


def test_deux_lignes_interverties_changent_la_semaine():
    """Aucune ligne n'est retouchée, mais l'ordre n'est plus le même."""
    apres = base_avant()
    apres["accessories"][0], apres["accessories"][1] = apres["accessories"][1], apres["accessories"][0]
    rendu = ecart(semaine_existante(base_avant()), generer_semaine(apres)["sessions"])
    assert rendu["changed"] is True
    assert all(not l["added"] and not l["movedFrom"] and not l["fields"]
               for s in rendu["sessions"] for l in s["lines"])


def test_l_ecart_du_contrat_range_les_retirees_dans_leur_seance():
    rendu = ecart(semaine_existante(base_avant()), generer_semaine(base_apres())["sessions"])
    lundi, mardi, _, _ = rendu["sessions"]
    assert [(r["at"], r["line"]["name"]) for r in lundi["removed"]] == [(7, "PECTORAL FLY")]
    assert [(r["at"], r["line"]["name"]) for r in mardi["removed"]] == [(0, "SQUAT")]
    assert rendu["changed"] is True and rendu["removedSessions"] == []


def test_chaque_champ_modifie_dit_sa_valeur_d_avant_et_d_apres():
    """De quoi écrire le résumé que le coach valide : « repos 150 → 90 », pas seulement « repos »."""
    lundi = ecart(semaine_existante(base_avant()), generer_semaine(base_apres())["sessions"])["sessions"][0]
    par_nom = {l["name"]: marque for l, marque in
               zip(generer_semaine(base_apres())["sessions"][0]["exercises"], lundi["lines"])}
    assert par_nom["CABLE ILIAC ROW"]["changes"] == [{"field": "rest", "before": "150", "after": "90"}]
    assert par_nom["PUSH UPS"]["changes"] == [
        {"field": "reps", "before": "10/12", "after": "8"},
        {"field": "rest", "before": "210", "after": "120"},
        # Le bi-set est défait : sa nature s'efface, et l'étiquette de groupe n'a rien à montrer.
        {"field": "groupKind", "before": "biset", "after": None},
        {"field": "groupId", "before": None, "after": None},
    ]
    # Les noms de champs restent ceux de `fields`, dans le même ordre.
    assert all([c["field"] for c in m["changes"]] == m["fields"] for m in lundi["lines"])
    # Une ligne déplacée sans retouche n'a aucun champ à dire.
    assert par_nom["DIPS"]["movedFrom"] == "Jeudi" and par_nom["DIPS"]["changes"] == []


def test_un_jour_vide_de_la_grille_emporte_sa_seance():
    apres = base_avant()
    apres["daySplit"][1]["tiers"] = {}
    apres["accessories"] = [a for a in apres["accessories"] if a["day"] != "J2"]
    rendu = ecart(semaine_existante(base_avant()), generer_semaine(apres)["sessions"])
    assert [s["name"] for s in rendu["removedSessions"]] == ["Mardi"]
    assert len(rendu["removedSessions"][0]["removed"]) == 6
    assert len(rendu["sessions"]) == 3
