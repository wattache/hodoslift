"""Les gestes qui retouchent une trame : chacun touche ce qu'on lui nomme, et rien d'autre."""

from __future__ import annotations

import copy

import pytest

from app.entrainement.generation_semaine import generer_semaine
from app.entrainement.operations_de_trame import Brouillon, OperationRefusee
from tests.cas_du_23_novembre import GESTES, base_apres, base_avant, trame_complete


def rejouer_le_23_novembre(brouillon: Brouillon) -> None:
    for operation, arguments in GESTES:
        getattr(brouillon, operation)(**copy.deepcopy(arguments))


def test_les_gestes_du_23_novembre_donnent_la_trame_d_apres():
    brouillon = Brouillon(base_avant())
    rejouer_le_23_novembre(brouillon)
    assert trame_complete(brouillon.base) == trame_complete(base_apres())
    assert generer_semaine(brouillon.base) == generer_semaine(base_apres())
    assert brouillon.anomalies() == []


def test_le_brouillon_ne_touche_pas_la_trame_qu_on_lui_donne():
    base = base_avant()
    rejouer_le_23_novembre(Brouillon(base))
    assert base == base_avant()


def test_modifier_n_ecrit_que_les_champs_nommes():
    """L'incrément et la charge d'une ligne retouchée ne bougent pas."""
    brouillon = Brouillon(base_avant())
    avant = copy.deepcopy(brouillon.base)
    brouillon.modifier_ligne("P7", {"sets": "5"})                   # DIPS tier 1
    assert brouillon.base["principles"][7] == {**avant["principles"][7], "sets": "5"}
    assert [l for i, l in enumerate(brouillon.base["principles"]) if i != 7] == \
           [l for i, l in enumerate(avant["principles"]) if i != 7]
    assert brouillon.base["accessories"] == avant["accessories"]


def test_un_champ_de_groupe_s_ecrit_sur_tout_le_groupe():
    """Retoucher le SECOND membre d'un bi-set : à l'enregistrement c'est le premier qui gagne."""
    brouillon = Brouillon(base_avant())
    brouillon.modifier_ligne("A6", {"rest": "90", "aimedRPE": "8"})
    premier, second = brouillon.base["accessories"][5], brouillon.base["accessories"][6]
    assert (premier["rest"], second["rest"]) == ("90", "90")
    # Le RPE n'appartient pas au groupe : il reste par ligne.
    assert (premier["aimedRPE"], second["aimedRPE"]) == ("7", "8")
    vendredi = generer_semaine(brouillon.base)["sessions"][3]
    assert [l["rest"] for l in vendredi["exercises"] if l["name"] == "BACK EXTENSION"] == ["90", "90"]


def test_le_rescape_d_un_bi_set_n_est_plus_lie():
    brouillon = Brouillon(base_avant())
    brouillon.retirer_ligne("A8")
    pompes = next(a for a in brouillon.base["accessories"] if a["name"] == "PUSH UPS")
    assert (pompes["groupId"], pompes["groupKind"], pompes["unbroken"]) == (None, None, False)


def test_une_etiquette_designe_la_meme_ligne_du_debut_a_la_fin():
    brouillon = Brouillon(base_avant())
    brouillon.retirer_ligne("A0")
    assert "LEG CURL" in brouillon.modifier_ligne("A1", {"rest": "120"})
    assert brouillon.ajouter_accessoire("J2", "PULLOVER", {"sets": "3"}).startswith("A11 ajoutée")
    with pytest.raises(OperationRefusee, match="A0"):
        brouillon.modifier_ligne("A0", {"rest": "60"})


@pytest.mark.parametrize("geste", [
    lambda b: b.modifier_ligne("Z9", {"rest": "60"}),
    lambda b: b.modifier_ligne("A7", {"repos": "60"}),
    lambda b: b.modifier_ligne("A7", {"name": "CURL"}),
    lambda b: b.modifier_ligne("A7", {"rest": "1'30"}),
    lambda b: b.modifier_ligne("A7", {"incrementUnit": "%"}),
    lambda b: b.modifier_ligne("A7", {"tier": 1}),
    lambda b: b.placer_mouvement("DIPS", "J9", 1),
    lambda b: b.placer_mouvement("DIPS", "J1", 4),
    lambda b: b.placer_mouvement("BENCH PRESS", "J1", 0),
    lambda b: b.ordonner_mouvements(["DIPS", "PULL UP"]),
    lambda b: b.ajouter_accessoire("J1", "CURL", {"sets": "3"}, apres="A0"),
    lambda b: b.ajouter_accessoire("J1", "CURL", {"sets": "3"}, apres="A7", avant="A9"),
    lambda b: b.ajouter_principe("DIPS", 0, {}),
    lambda b: b.deplacer_accessoire("P0", "J1"),
    lambda b: b.lier(["A7", "A0"]),
    lambda b: b.lier(["A7", "A9"]),
    lambda b: b.delier("A7"),
])
def test_un_geste_refuse_ne_modifie_rien(geste):
    brouillon = Brouillon(base_avant())
    with pytest.raises(OperationRefusee):
        geste(brouillon)
    assert brouillon.base == base_avant()


def test_un_placement_sans_ligne_est_signale_jusqu_a_ce_qu_on_le_retire():
    brouillon = Brouillon(base_avant())
    rendu = brouillon.retirer_ligne("P8")
    assert "J2 place SQUAT tier 1, mais aucune ligne SQUAT de tier 1 n'existe" in rendu
    assert "⚠" not in brouillon.placer_mouvement("SQUAT", "J2", 0)
    # Dans l'autre sens : une ligne que la grille ne place nulle part.
    assert "n'est placée sur aucun jour" in brouillon.placer_mouvement("BENCH PRESS", "J4", 0)


def test_un_exercice_inconnu_est_garde_et_signale_avec_ses_voisins():
    bibliotheque = ["REAR DELT FLY", "PECTORAL FLY", "Shrug", "PULLOVER"]
    brouillon = Brouillon(base_avant(), exercices=bibliotheque)
    brouillon.ajouter_accessoire("J2", "SCAPULAR FLY", {"sets": "3", "reps": "10"})
    brouillon.ajouter_accessoire("J2", "shrug", {"sets": "3"})
    brouillon.ajouter_accessoire("J2", "PULLOVER", {"sets": "3"})
    assert [a["name"] for a in brouillon.base["accessories"] if a["day"] == "J2"][-3:] == [
        "SCAPULAR FLY", "Shrug", "PULLOVER"]
    assert list(brouillon.inconnus) == ["SCAPULAR FLY"]
    assert "PECTORAL FLY" in brouillon.inconnus["SCAPULAR FLY"]


def test_deplacer_un_membre_emmene_son_groupe_et_rien_ne_s_insere_dedans():
    brouillon = Brouillon(base_avant())
    brouillon.deplacer_accessoire("A6", "J2", avant="A0")
    mardi = [a["name"] for a in brouillon.base["accessories"] if a["day"] == "J2"]
    assert mardi == ["BACK EXTENSION", "BACK EXTENSION", "HIPTHRUST", "LEG CURL"]
    brouillon.ajouter_accessoire("J2", "PULLOVER", {"sets": "3"}, apres="A5")
    mardi = [a["name"] for a in brouillon.base["accessories"] if a["day"] == "J2"]
    assert mardi == ["BACK EXTENSION", "BACK EXTENSION", "PULLOVER", "HIPTHRUST", "LEG CURL"]


def test_lier_puis_delier():
    brouillon = Brouillon(base_avant())
    brouillon.lier(["A10", "A7"], "dropset")
    lundi = [(a["name"], a["groupKind"]) for a in brouillon.base["accessories"] if a["day"] == "J1"]
    assert lundi == [("PECTORAL FLY", "biset"), ("PUSH UPS", "biset"),
                     ("TRICEPS EXTENSION", "dropset"), ("CABLE ILIAC ROW", "dropset")]
    brouillon.delier("A7")
    assert [a["groupId"] for a in brouillon.base["accessories"]
            if a["name"] in ("TRICEPS EXTENSION", "CABLE ILIAC ROW")] == [None, None]


def test_l_etat_rendu_suit_l_ordre_de_la_trame_pas_celui_des_etiquettes():
    """Ce que l'opération rend est ce que le rédacteur croit : une ligne insérée EN TÊTE
    doit s'y lire en tête, sinon il la « redéplace » tour après tour."""
    brouillon = Brouillon(base_avant())
    rendu = brouillon.ajouter_accessoire("J2", "PULLOVER", {"sets": "3"}, avant="A0")
    assert rendu.index("A11 PULLOVER") < rendu.index("A0 HIPTHRUST") < rendu.index("A1 LEG CURL")
    brouillon.ajouter_principe("DIPS", 1, {"sets": "2", "reps": "3"}, apres="P7")
    description = brouillon.decrire()
    assert description.index("P7 DIPS") < description.index("P18 DIPS") < description.index("P8 SQUAT")


def test_la_description_porte_les_etiquettes_et_les_increments():
    texte = Brouillon(base_avant()).decrire()
    assert "P7 DIPS · tier 1 · 4 × 8 · charge 35 · incrément 5 kg" in texte
    assert "A5 BACK EXTENSION · 3 × 20 s · repos 150 · RPE 7 · incrément 0.5 rpe · groupe g-dos (biset), sans lâcher" in texte
    assert "J1 (Lundi) — principaux : DIPS tier 3, PULL UP tier 1, MUSCLE UP tier 1" in texte


def test_un_jour_se_designe_par_son_nom_et_s_ecrit_par_sa_cle():
    """`day` rattache l'accessoire à sa séance par égalité de chaîne : rangé sous
    « lundi », il ne tomberait nulle part."""
    brouillon = Brouillon(base_avant())
    brouillon.ajouter_accessoire("lundi", "CURL", {"sets": "3"})
    assert [a["day"] for a in brouillon.base["accessories"] if a["name"] == "CURL"] == ["J4", "J1"]
    brouillon.placer_mouvement("BENCH PRESS", "Mardi", 2)
    assert brouillon.base["daySplit"][1]["tiers"]["BENCH PRESS"] == 2
    brouillon.deplacer_accessoire("A0", "VENDREDI")
    assert next(a for a in brouillon.base["accessories"] if a["name"] == "HIPTHRUST")["day"] == "J5"
    assert "J3 (Mercredi)" in brouillon.etat_du_jour("mercredi")
    lundi = next(s for s in generer_semaine(brouillon.base)["sessions"] if s["name"] == "Lundi")
    assert "CURL" in [l["name"] for l in lundi["exercises"]]


def test_un_jour_se_designe_par_le_libelle_du_coach_s_il_est_seul_a_le_porter():
    base = base_avant()
    base["daySplit"][2]["label"] = "Jambes"
    brouillon = Brouillon(base)
    brouillon.ajouter_accessoire("jambes", "CURL", {"sets": "3"})
    assert brouillon.base["accessories"][-1]["day"] == "J3"
    # Deux jours du même nom : le nom ne désigne plus rien, la clé si.
    base["daySplit"][5]["label"] = "Jambes"
    double = Brouillon(base)
    with pytest.raises(OperationRefusee, match="plusieurs jours"):
        double.ajouter_accessoire("Jambes", "CURL", {"sets": "3"})
    assert double.base == base
    double.ajouter_accessoire("J6", "CURL", {"sets": "3"})
