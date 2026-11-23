"""Reporter la trame sur la semaine 1 qui existe — `alignWeek` de `PUT /base`, et son aperçu.

Ce que ces specs gardent :

  1. L'IDENTITÉ. Une ligne gardée reste la même ligne : déplacée ou réécrite,
     jamais supprimée puis recréée.
  2. LA GARDE. Une semaine entraînée, ou suivie d'une autre, ne se réécrit pas —
     et la trame non plus, puisque c'est une seule transaction.
  3. L'ANNONCE. `week-diff` dit ce que `alignWeek` écrit, et plus rien une fois écrit.
"""

from sqlalchemy import event, text

from tests.test_generation_semaine import _AUTH, _P, _accessoire, _base, _client, _generer, _poser_la_base, _principe


def _avant() -> dict:
    return _base(
        daySplit=[{"day": "J1", "tiers": {"MUSCLE UP": 1, "DIPS": 3}},
                  {"day": "J2", "tiers": {"SQUAT": 1, "DIPS": 1}}],
        selectedPrincipaux=["MUSCLE UP", "DIPS", "SQUAT"],
        principles=[_principe("MUSCLE UP", 1, weight="5", increment="1.25"),
                    _principe("DIPS", 1, sets="4", reps="8", weight="35", increment="5"),
                    _principe("DIPS", 3, sets="3", reps="10", weight="15", increment="5"),
                    _principe("SQUAT", 1, weight="135", increment="5")],
        accessories=[_accessoire("CURL", "J1", rest="150"),
                     _accessoire("FACE PULL", "J1", groupId="g1", groupKind="biset", rest="210"),
                     _accessoire("ROWING", "J1", groupId="g1", groupKind="biset", rest="210"),
                     _accessoire("LEG CURL", "J2")],
    )


def _apres() -> dict:
    """DIPS intervertis, SQUAT retiré, un repos raccourci, un bi-set défait, un SHRUG ajouté."""
    base = _avant()
    base["daySplit"] = [{"day": "J1", "tiers": {"MUSCLE UP": 1, "DIPS": 1}},
                        {"day": "J2", "tiers": {"DIPS": 3}}]
    base["principles"] = [p for p in base["principles"] if p["name"] != "SQUAT"]
    curl, _, rowing, leg_curl = base["accessories"]
    curl["rest"] = "90"
    rowing.update(groupId="", groupKind=None, rest="120")
    base["accessories"] = [curl, rowing, _accessoire("SHRUG", "J2", sets="3", reps="10"), leg_curl]
    return base


def _ecrire(monde, base: dict, **corps):
    return _client().put(f"/programs/{_P}/blocks/{monde['bloc']}/base", headers=_AUTH,
                         json={"base": base, **corps})


def _comparer(monde, base: dict, **corps):
    r = _client().post(f"/programs/{_P}/blocks/{monde['bloc']}/base/week-diff", headers=_AUTH,
                       json={"base": base, **corps})
    assert r.status_code == 200, r.text[:300]
    return r.json()


def _lignes(monde) -> list[tuple]:
    """(séance, mouvement, tier, id) de la semaine 1, dans l'ordre — lu en base, pas par l'API."""
    return [tuple(r) for r in monde["pg"].execute(text(
        "SELECT s.name, e.name, e.tier, e.id::text FROM training_exercises e "
        "JOIN training_sessions s ON s.id = e.session_id "
        "JOIN training_weeks w ON w.id = s.week_id "
        "WHERE w.block_id = CAST(:b AS uuid) AND w.number = 1 ORDER BY s.position, e.position"),
        {"b": monde["bloc"]}).all()]


def _colonnes(monde, ligne_id: str, colonnes: str) -> tuple:
    return tuple(monde["pg"].execute(text(
        f"SELECT {colonnes} FROM training_exercises WHERE id = CAST(:e AS uuid)"), {"e": ligne_id}).one())


def _semaine_generee(monde) -> list[tuple]:
    _poser_la_base(monde, _avant())
    assert _generer(monde).status_code == 201
    return _lignes(monde)


def test_reporter_garde_l_identite_des_lignes(monde):
    avant = _semaine_generee(monde)
    ident = {(seance, nom, tier): i for seance, nom, tier, i in avant}

    assert _ecrire(monde, _apres(), alignWeek=True).status_code == 200
    apres = _lignes(monde)

    assert [l[:3] for l in apres] == [
        ("J1", "MUSCLE UP", 1), ("J1", "DIPS", 1), ("J1", "CURL", None), ("J1", "ROWING", None),
        ("J2", "DIPS", 3), ("J2", "SHRUG", None), ("J2", "LEG CURL", None)]
    par_place = {l[:3]: l[3] for l in apres}
    # Les deux DIPS ont changé de jour : ce sont les lignes d'avant, déplacées.
    assert par_place[("J1", "DIPS", 1)] == ident[("J2", "DIPS", 1)]
    assert par_place[("J2", "DIPS", 3)] == ident[("J1", "DIPS", 3)]
    for place in (("J1", "MUSCLE UP", 1), ("J1", "CURL", None), ("J1", "ROWING", None),
                  ("J2", "LEG CURL", None)):
        assert par_place[place] == ident[place]
    # Deux lignes parties, une créée — et rien d'autre.
    ids_avant, ids_apres = {l[3] for l in avant}, {l[3] for l in apres}
    assert ids_avant - ids_apres == {ident[("J2", "SQUAT", 1)], ident[("J1", "FACE PULL", None)]}
    assert ids_apres - ids_avant == {par_place[("J2", "SHRUG", None)]}

    assert _colonnes(monde, par_place[("J1", "CURL", None)], "rest") == ("90",)
    # Le rescapé d'un bi-set défait n'a plus ni lien ni nature.
    assert _colonnes(monde, par_place[("J1", "ROWING", None)], "rest, group_id, group_kind") == ("120", None, None)
    # La charge d'une ligne déplacée n'a pas bougé.
    assert _colonnes(monde, par_place[("J1", "DIPS", 1)], "sets, reps, weight, increment") == ("4", "8", "35", "5")


def test_les_seances_restent_les_memes_et_sont_marquees_modifiees(monde):
    _semaine_generee(monde)
    lire = text("SELECT s.id::text, s.name, s.modifiee_par FROM training_sessions s "
                "JOIN training_weeks w ON w.id = s.week_id WHERE w.block_id = CAST(:b AS uuid) "
                "ORDER BY s.position")
    avant = monde["pg"].execute(lire, {"b": monde["bloc"]}).all()
    assert _ecrire(monde, _apres(), alignWeek=True).status_code == 200
    apres = monde["pg"].execute(lire, {"b": monde["bloc"]}).all()
    assert [(r[0], r[1]) for r in apres] == [(r[0], r[1]) for r in avant]
    assert [r[2] for r in apres] == ["coach-1", "coach-1"]


def test_week_diff_annonce_ce_que_le_report_ecrit(monde):
    _semaine_generee(monde)
    annonce = _comparer(monde, _apres())
    assert annonce["alignable"] is True and annonce["diff"]["changed"] is True
    lundi, mardi = annonce["diff"]["sessions"]
    assert [(l["added"], l["movedFrom"], l["fields"]) for l in lundi["lines"]] == [
        (False, None, []), (False, "J2", []), (False, None, ["rest"]),
        (False, None, ["rest", "groupKind", "groupId"])]
    assert [(l["added"], l["movedFrom"]) for l in mardi["lines"]] == [
        (False, "J1"), (True, None), (False, None)]
    assert [r["line"]["name"] for r in lundi["removed"]] == ["FACE PULL"]
    assert [r["line"]["name"] for r in mardi["removed"]] == ["SQUAT"]
    assert [l["name"] for l in annonce["week"]["sessions"][1]["exercises"]] == ["DIPS", "SHRUG", "LEG CURL"]

    assert _ecrire(monde, _apres(), alignWeek=True).status_code == 200
    assert _comparer(monde, _apres())["diff"]["changed"] is False


def test_week_diff_ne_lit_que_ce_qu_il_compare(monde):
    """Appelé à chaque retouche de la trame : il lit les séances, pas le bloc entier.

    Mesuré en production avant ce test : douze lectures par frappe, dont sept pour
    des objectifs, un avancement et une trame que la comparaison n'utilise pas."""
    _semaine_generee(monde)
    lectures: list[str] = []

    def compter(conn, cursor, statement, parameters, context, executemany):
        if statement.lstrip().upper().startswith("SELECT"):
            lectures.append(statement)

    event.listen(monde["pg"], "before_cursor_execute", compter)
    try:
        annonce = _comparer(monde, _apres())
    finally:
        event.remove(monde["pg"], "before_cursor_execute", compter)
    # Le résultat n'a pas changé…
    assert annonce["alignable"] is True and annonce["diff"]["changed"] is True
    # … et il coûte six lectures : le droit d'accès, l'appartenance du bloc, ses
    # semaines, leurs séances, leurs lignes, et la garde de réalisé.
    assert len(lectures) <= 6, "\n".join(l[:80] for l in lectures)


def test_sans_alignWeek_la_semaine_ne_bouge_pas(monde):
    """La trame rejouée par la file hors ligne ne réécrit pas une semaine."""
    avant = _semaine_generee(monde)
    assert _ecrire(monde, _apres()).status_code == 200
    assert _lignes(monde) == avant
    assert _comparer(monde, _apres())["diff"]["changed"] is True


def test_une_semaine_entrainee_ne_se_reporte_pas_et_la_trame_non_plus(monde):
    avant = _semaine_generee(monde)
    monde["pg"].execute(text("UPDATE training_exercises SET felt_rpe = '8' WHERE id = CAST(:e AS uuid)"),
                        {"e": avant[0][3]})
    r = _ecrire(monde, _apres(), alignWeek=True)
    assert r.status_code == 409 and r.json()["code"] == "semaine_non_alignable"
    assert _lignes(monde) == avant
    # La trame est restée celle d'avant : SQUAT y est encore.
    assert monde["pg"].execute(text(
        "SELECT count(*) FROM training_base_principles WHERE block_id = CAST(:b AS uuid) AND name = 'SQUAT'"),
        {"b": monde["bloc"]}).scalar() == 1
    assert _comparer(monde, _apres())["alignable"] is False


def test_un_bloc_qui_a_une_semaine_2_ne_se_reporte_pas(monde):
    avant = _semaine_generee(monde)
    assert _client().post(f"/programs/{_P}/blocks/{monde['bloc']}/next-week", headers=_AUTH).status_code == 201
    r = _ecrire(monde, _apres(), alignWeek=True)
    assert r.status_code == 409 and r.json()["code"] == "semaine_non_alignable"
    assert _lignes(monde) == avant


def test_sans_semaine_alignable_l_ecart_se_lit_contre_la_reference(monde):
    """Bloc sans semaine : l'écart d'une proposition se mesure à la trame d'avant."""
    _poser_la_base(monde, _avant())
    assert _comparer(monde, _apres())["diff"]["changed"] is False
    contre = _comparer(monde, _apres(), reference=_avant())
    assert contre["alignable"] is False and contre["diff"]["changed"] is True
    assert [r["line"]["name"] for r in contre["diff"]["sessions"][1]["removed"]] == ["SQUAT"]


def test_un_jour_ouvert_cree_sa_seance_et_un_jour_vide_perd_la_sienne(monde):
    _semaine_generee(monde)
    base = _avant()
    # J2 se vide entièrement, J3 s'ouvre avec le SQUAT.
    base["daySplit"] = [{"day": "J1", "tiers": {"MUSCLE UP": 1, "DIPS": 3}},
                        {"day": "J2", "tiers": {}},
                        {"day": "J3", "tiers": {"SQUAT": 1, "DIPS": 1}}]
    base["accessories"][3]["day"] = "J3"
    # Trois jours sur un cycle de trois : les séances portent leur `J<n>`.
    avant = _lignes(monde)
    assert _ecrire(monde, base, alignWeek=True).status_code == 200
    apres = _lignes(monde)
    assert [l[:3] for l in apres] == [
        ("J1", "MUSCLE UP", 1), ("J1", "DIPS", 3), ("J1", "CURL", None), ("J1", "FACE PULL", None),
        ("J1", "ROWING", None), ("J3", "DIPS", 1), ("J3", "SQUAT", 1), ("J3", "LEG CURL", None)]
    # Les lignes ont suivi : aucune n'a été recréée.
    assert {l[3] for l in apres} == {l[3] for l in avant}
