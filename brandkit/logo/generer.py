"""Génère les SVG du logo HodosLift dans logo/svg/, pour les trois coloris.

`or` et `blanc` découpent un filet autour de la crête : il prend la couleur du
fond, donc ces deux coloris ne vivent que sur fond sombre. `noir` est le
dessin de `or`, mais ses découpes laissent voir un disque noir posé dessous au
lieu du fond : même rendu sur fond sombre, et il tient sur n'importe quel fond.

Lancer depuis la racine : python3 brandkit/logo/generer.py
"""
from pathlib import Path

OR, BLANC, NOIR = '#D4A843', '#EEECF2', '#1B1B20'
CRETE = "M7.4 21.4 L10.6 18 L13.2 20.4 L16 16 L18.8 18.6 L24.6 12.4"
CRETE_PETITE = "M2.6 11.4 L5 9 L6.6 10.4 L8 8 L9.4 9.4 L13.2 5.2"
SORTIE = Path(__file__).parent / 'svg'


def mesures(petit):
    """16 px : sans anneau, qui bave à cette taille."""
    if petit:
        return dict(v=16, r=7.6, c=8, chemin=CRETE_PETITE, ep=1.5, filet=2.6, n=1.9, trou=0.9, anneau=None)
    return dict(v=32, r=15, c=16, chemin=CRETE, ep=2.3, filet=3.9, n=3.1, trou=1.5, anneau=(11.6, 1.3))


def symbole_decoupe(nom, disque, crete, petit=False):
    """Disque plein ; anneau, crête et nœud découpés avec un filet, puis la crête redessinée en couleur."""
    m = mesures(petit)
    v, c = m['v'], m['c']
    anneau = (f'<circle cx="{c}" cy="{c}" r="{m["anneau"][0]}" fill="none" stroke="#000" stroke-width="{m["anneau"][1]}"/>'
              if m['anneau'] else '')
    return (f'<mask id="{nom}"><rect width="{v}" height="{v}" fill="#fff"/>{anneau}'
            f'<path d="{m["chemin"]}" fill="none" stroke="#000" stroke-width="{m["filet"]}" stroke-linejoin="round" stroke-linecap="round"/>'
            f'<circle cx="{c}" cy="{c}" r="{m["n"] + (m["filet"] - m["ep"]) / 2}" fill="#000"/></mask>'
            f'<circle cx="{c}" cy="{c}" r="{m["r"]}" fill="{disque}" mask="url(#{nom})"/>'
            f'<mask id="{nom}-n"><rect width="{v}" height="{v}" fill="#fff"/><circle cx="{c}" cy="{c}" r="{m["trou"]}" fill="#000"/></mask>'
            f'<g mask="url(#{nom}-n)"><path d="{m["chemin"]}" fill="none" stroke="{crete}" stroke-width="{m["ep"]}" stroke-linejoin="miter"/>'
            f'<circle cx="{c}" cy="{c}" r="{m["n"]}" fill="{crete}"/></g>')


def symbole_sur_noir(nom, disque, crete, petit=False):
    """Le dessin découpé, posé sur un disque noir : les découpes montrent du noir, pas le fond.

    Le disque noir est un peu plus petit que le disque or, pour qu'aucun liseré
    noir ne déborde du bord une fois lissé."""
    m = mesures(petit)
    c = m['c']
    return f'<circle cx="{c}" cy="{c}" r="{m["r"] - 0.6}" fill="{NOIR}"/>' + symbole_decoupe(nom, disque, crete, petit)


def svg(v, corps, w=None, h=None, titre='HodosLift'):
    w, h = w or v, h or v
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" '
            f'role="img" aria-label="{titre}"><title>{titre}</title>{corps}</svg>\n')


NOM = ('<text x="44" y="31" font-family="Barlow Condensed, sans-serif" font-weight="700" font-size="30" '
       'letter-spacing="1.4" fill="#EEECF2">HODOS<tspan fill="#D4A843">LIFT</tspan></text>')

COLORIS = (
    ('or', symbole_decoupe, OR, BLANC),
    ('blanc', symbole_decoupe, BLANC, OR),
    ('noir', symbole_sur_noir, OR, BLANC),
)

for coloris, dessin, disque, lignes in COLORIS:
    (SORTIE / f'symbole-{coloris}.svg').write_text(svg(32, dessin(f'hl-{coloris}', disque, lignes)))
    (SORTIE / f'favicon-{coloris}.svg').write_text(svg(16, dessin(f'hl-{coloris}-p', disque, lignes, petit=True)))
    (SORTIE / f'lockup-{coloris}.svg').write_text(
        svg(32, f'<g transform="translate(2,4)">{dessin(f"hl-{coloris}-l", disque, lignes)}</g>{NOM}', 230, 40))
