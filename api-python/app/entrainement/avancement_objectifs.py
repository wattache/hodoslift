"""Où en est l'athlète sur chaque objectif de bloc (FRE-254).

Un objectif se pose depuis UNE LIGNE DE LA BASE de son bloc (William, 25/10) —
un principe et son tier, ou un renfo — et en garde l'identité : mouvement,
variantes, format, tempo, tier. « Où j'en suis » = la meilleure charge RÉALISÉE
par les lignes de semaine du bloc qui ont cette identité. Ni séries, ni reps, ni
charge n'y entrent : elles progressent d'une semaine à l'autre.

C'est un objectif DE BLOC : ni un objectif d'athlète, ni un record. La jauge
part d'un pas sous la charge de la première semaine mesurée : la S1 réussie
compte.

SEMAINE PAR SEMAINE (FRE-267) : quand la ligne de BASE porte une charge et un
incrément en kilos, chaque semaine a sa charge PRÉVUE (celle que la génération
écrirait, exceptions de la trame comprises, sur les semaines prévues du bloc,
quatre par défaut) et, une fois jouée, sa charge FAITE — la meilleure des lignes
comparables de cette semaine.

⚠️ RIEN N'EST INVENTÉ : non lié à une ligne (posé avant la règle), `sans_ligne` ;
sans série réalisée, `sans_mesure` (jamais une jauge à zéro) ; sans charge visée,
`sans_cible` — c'est là que la coche reste le seul signal.
"""
from __future__ import annotations

import re

from sqlalchemy import text

from app.entrainement.records import SERIE_PROUVEE, SERIES_COMPTEES, TRACE_ARBRE
from app.entrainement.regles_par_semaine import charges_prevues

# Les lignes réalisées du programme, réduites à ce que l'appariement lit. Une
# ligne sans charge lisible (`ff_charge` NULL : poids du corps écrit en lettres)
# ne mesure rien et n'est pas lue.
#
# ⚠️ La charge est celle de la SÉRIE TENUE la plus lourde : `weight_done` est la
# moyenne d'une saisie par série, et une série échouée n'atteint rien.
_LIGNES = f"""
    SELECT w.block_id::text AS bloc, w.number AS semaine, x.name, x.variant, x.format, x.tempo, x.tier,
           coalesce(x.kind, 'training') AS kind, top.charge_top AS charge
    FROM training_exercises x
    JOIN training_sessions s ON s.id = x.session_id
    JOIN training_weeks w ON w.id = s.week_id
    CROSS JOIN LATERAL ff_top_serie(
        ff_num({SERIES_COMPTEES}), NULL, coalesce(ff_charge(x.weight_done), ff_charge(x.weight)),
        x.felt_rpe_by_set, NULL, ff_charge_by_set(x.weight_done_by_set)) top
    {{portee}}
      AND {TRACE_ARBRE}
      AND {SERIE_PROUVEE}
      AND top.charge_top IS NOT NULL
"""


# Les lignes de BASE et les semaines prévues de chaque bloc : de quoi écrire le
# plan d'un objectif. Une ligne sans nom ne porte aucun objectif. Les exceptions
# d'un principe et les disques de l'athlète changent les charges prévues ; un
# renfo n'a pas d'exception.
_DISQUES = """(SELECT a.disques_techniques FROM training_macros mm
               JOIN programs p ON p.id = mm.program_id JOIN athletes a ON a.id = p.athlete_id
               WHERE mm.id = b.macro_id)"""
_BASES = f"""
    SELECT l.block_id::text AS bloc, 'principe' AS source, coalesce(l.kind, 'training') AS kind, l.tier, l.name, l.variant, l.format,
           l.tempo, l.weight, l.increment, l.increment_unit, b.semaines_prevues,
           (SELECT jsonb_agg(jsonb_build_object('week', r.semaine, 'loadPercent', r.pourcentage)
                             ORDER BY r.semaine)
            FROM regles_de_principe r
            WHERE r.principe_id = l.id AND r.pourcentage IS NOT NULL) AS regles,
           {_DISQUES} AS disques
    FROM training_base_principles l JOIN training_blocks b ON b.id = l.block_id
    {{portee}} AND l.name IS NOT NULL
    UNION ALL
    SELECT l.block_id::text, 'renfo', coalesce(l.kind, 'training'), NULL, l.name, l.variant, l.format,
           l.tempo, l.weight, l.increment, l.increment_unit, b.semaines_prevues,
           NULL, {_DISQUES}
    FROM training_base_accessories l JOIN training_blocks b ON b.id = l.block_id
    {{portee}} AND l.name IS NOT NULL
"""


def bases_des_blocs(conn, *, program_id: str | None = None, block_id: str | None = None) -> dict[str, list[dict]]:
    """Les lignes de BASE, groupées par bloc — sur un programme, ou un seul bloc."""
    if block_id is not None:
        portee, p = "WHERE l.block_id = CAST(:bid AS uuid)", {"bid": block_id}
    else:
        portee = "JOIN training_macros m ON m.id = b.macro_id WHERE m.program_id = :pid"
        p = {"pid": program_id}
    par_bloc: dict[str, list[dict]] = {}
    for r in conn.execute(text(_BASES.format(portee=portee)), p).mappings():
        par_bloc.setdefault(r["bloc"], []).append(dict(r))
    return par_bloc


def lignes_realisees(conn, *, program_id: str | None = None, block_id: str | None = None) -> dict[str, list[dict]]:
    """Les lignes réalisées, groupées par bloc — sur un programme, ou un seul bloc."""
    if block_id is not None:
        portee, p = "WHERE w.block_id = CAST(:bid AS uuid)", {"bid": block_id}
    else:
        portee = ("JOIN training_blocks b ON b.id = w.block_id "
                  "JOIN training_macros m ON m.id = b.macro_id WHERE m.program_id = :pid")
        p = {"pid": program_id}
    par_bloc: dict[str, list[dict]] = {}
    for r in conn.execute(text(_LIGNES.format(portee=portee)), p).mappings():
        par_bloc.setdefault(r["bloc"], []).append(dict(r))
    return par_bloc


def _cle(v) -> str:
    return (v or "").strip().lower()


def _variantes(v) -> str:
    """Une variante d'objectif (« CHEST + DS ») ou une liste de ligne, sans ordre ni casse."""
    morceaux = v if isinstance(v, (list, tuple)) else re.split(r"\s*\+\s*", v or "")
    return "+".join(sorted(_cle(m) for m in morceaux if _cle(m)))


def _nombre(v) -> float | None:
    try:
        n = float(str(v).replace(",", ".").strip())
    except (TypeError, ValueError):
        return None
    return n


def cle_du_lien(objectif: dict) -> tuple | None:
    """La ligne de BASE à laquelle l'objectif tient — `None` s'il n'est pas lié.

    Deux objectifs d'un même bloc ne peuvent pas tenir à la même ligne : le
    second serait un doublon (`replace_objectives` le refuse)."""
    if objectif.get("source") not in ("principe", "renfo"):
        return None
    return (objectif.get("source"), objectif.get("tier") if objectif.get("source") == "principe" else None,
            _cle(objectif.get("exercise")), _variantes(objectif.get("variant")),
            _cle(objectif.get("format")), _cle(objectif.get("tempo")))


def _ligne_de_base(objectif: dict, base: list[dict]) -> dict | None:
    """La ligne de BASE à laquelle l'objectif tient, tant qu'elle est dans la trame."""
    lien = cle_du_lien(objectif)
    if lien is None:
        return None
    return next((l for l in base if cle_du_lien({
        "source": l["source"], "tier": l["tier"], "exercise": l["name"],
        "variant": l["variant"] or [], "format": l["format"], "tempo": l["tempo"]}) == lien), None)


def _plan(objectif: dict, ligne: dict | None) -> list[float]:
    """Les charges prévues de S1 à la dernière semaine prévue, depuis la ligne de
    BASE de l'objectif ; vide sans ligne, sans charge ou sans incrément en kilos."""
    if ligne is None or (ligne["increment_unit"] or "kg") != "kg":
        return []
    depart, pas = _nombre(ligne["weight"]), _nombre(ligne["increment"])
    if depart is None or not pas:
        return []
    return charges_prevues(ligne["name"], depart, pas, ligne.get("regles"),
                           ligne["semaines_prevues"] or 4,
                           [float(d) for d in ligne.get("disques") or []])


def avancement(objectif: dict, lignes: list[dict], base: list[dict] | None = None) -> dict:
    """L'avancement d'UN objectif, contre les lignes réalisées de SON bloc.

    `objectif` porte les colonnes de `block_objectives`. Rend `etat` parmi
    `atteint`, `dans_la_cible`, `en_route`, `sans_ligne`, `sans_mesure`, `sans_cible`, et les
    nombres qui le justifient (`fait`, `semaine`, `depart`, `reste`, `jauge`)."""
    bas, haut = _nombre(objectif.get("weight_min")), _nombre(objectif.get("weight_max"))
    # Une fourchette se rejoint par sa borne BASSE : sous elle on est en route,
    # au-dessus on est dans la cible.
    cible_basse = bas if bas is not None else haut

    lie = objectif.get("source") in ("principe", "renfo")
    tier = objectif.get("tier") if objectif.get("source") == "principe" else None
    ligne_de_base = _ligne_de_base(objectif, base or [])
    # La nature vient de la trame : un objectif du kiné se mesure sur ses lignes, et
    # un échauffement n'atteint pas un objectif de travail.
    nature = (ligne_de_base or {}).get("kind") or "training"
    comparables = [
        l for l in lignes
        if lie
        and _cle(l["name"]) == _cle(objectif.get("exercise"))
        and _variantes(l["variant"] or []) == _variantes(objectif.get("variant"))
        and _cle(l["format"]) == _cle(objectif.get("format"))
        and _cle(l["tempo"]) == _cle(objectif.get("tempo"))
        and l["tier"] == tier
        and (l.get("kind") or "training") == nature
    ]
    fait = semaine = depart = None
    if comparables:
        meilleure = max(comparables, key=lambda l: (float(l["charge"]), -l["semaine"]))
        fait, semaine = float(meilleure["charge"]), meilleure["semaine"]
        premiere = min(l["semaine"] for l in comparables)
        depart = min(float(l["charge"]) for l in comparables if l["semaine"] == premiere)

    plan = _plan(objectif, ligne_de_base)
    faites: dict[int, float] = {}
    for l in comparables:
        faites[l["semaine"]] = max(faites.get(l["semaine"], float("-inf")), float(l["charge"]))
    nb = max([len(plan), *faites])
    semaines = [{"semaine": n, "prevu": plan[n - 1] if n <= len(plan) else None, "fait": faites.get(n)}
                for n in range(1, nb + 1)]

    sortie = {"fait": fait, "semaine": semaine, "depart": depart, "reste": None, "jauge": None,
              "semaines": semaines}
    if objectif.get("atteint_le"):
        return {**sortie, "etat": "atteint", "jauge": 1.0}
    if cible_basse is None:
        return {**sortie, "etat": "sans_cible"}
    if not lie:
        return {**sortie, "etat": "sans_ligne"}
    if fait is None:
        return {**sortie, "etat": "sans_mesure"}
    if fait >= cible_basse:
        return {**sortie, "etat": "dans_la_cible", "reste": 0.0, "jauge": 1.0}
    # ⚠️ LA SEMAINE 1 COMPTE : la jauge part d'un pas SOUS la S1, pas de la S1.
    # Sur N semaines, le chemin S1 → cible fait N − 1 pas ; la S1 réussie en
    # est un de plus. Avec un plan à 4 semaines, S3 faite = 3/4, pas 2/3.
    etendue = cible_basse - depart
    nb_semaines = next((l["semaines_prevues"] for l in (base or []) if l.get("semaines_prevues")), None) or 4
    pas = etendue / (nb_semaines - 1) if nb_semaines > 1 else etendue
    jauge = (fait - depart + pas) / (etendue + pas) if etendue > 0 else 0.0
    return {**sortie, "etat": "en_route", "reste": round(cible_basse - fait, 2),
            "jauge": round(min(max(jauge, 0.0), 1.0), 3)}
