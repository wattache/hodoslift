# Brandkit HodosLift

## Le logo

Un disque de compétition, et une crête qui monte : la progression d'un bloc à
l'autre jusqu'au jour J. Le nœud au centre est le trou du disque, posé sur la
crête.

Trois coloris :

| coloris | disque | crête | sert à |
| -- | -- | -- | -- |
| `or` | or | blanche | le coloris principal, sur fond sombre |
| `blanc` | blanc | or | la variante, pour alterner en comm |
| `noir` | or | blanche | le dessin de `or`, lignes peintes en noir : **tient sur tous les fonds** (photo de profil, documents, fond clair) |

⚠️ `or` et `blanc` ont leurs lignes découpées : elles prennent la couleur du
fond. Sur fond sombre, `or` et `noir` sont identiques ; sur fond clair, seul
`noir` garde ses lignes noires, et `blanc` disparaît.

- `logo/svg/` : `symbole-*` (32 px et plus), `favicon-*` (16 px : sans
  anneau, qui bave à cette taille), `lockup-*` (symbole + nom).
- `logo/png/` : les mêmes en PNG transparent. **Pour le nom, prendre le PNG** :
  le SVG écrit le nom en texte, et hors navigateur il retombe sur une police
  système.
- `logo/planche.png` : tous les usages côte à côte (grand, favicon, rond, fond clair).

Le nom s'écrit **HODOS** en blanc et **LIFT** en or, en Barlow Condensed 700.

## Couleurs

| nom | valeur | usage |
| -- | -- | -- |
| or | `#D4A843` | l'accent : une seule chose par visuel |
| blanc | `#EEECF2` | texte, coloris blanc du logo |
| gris | `#9A96A2` | texte secondaire |
| fond | `#1B1B20` | fond de l'app et des visuels |

## Polices

Celles de l'app, servies par `web/node_modules/@fontsource` :

- **Barlow Condensed** 700 : titres, en capitales ;
- **Barlow** 400 : texte courant ;
- **IBM Plex Mono** 500 : les chiffres.

## Instagram

`instagram/` : 8 posts 1080×1350 et trois photos de profil (une par coloris) dans `posts/`,
légendes, bio et hashtags dans `legendes.md`. Les visuels sortent de
`posts.html`. Les captures (`captures/`) viennent du dev-mock : l'athlète est
fictive, et aucun visuel ne doit montrer une donnée de production.

## Refaire les exports

```bash
python3 brandkit/logo/generer.py
node brandkit/exporter.mjs
```

Depuis la racine du dépôt. Le premier dessine les SVG des trois coloris, le
second regénère `logo/png/` et `instagram/posts/` à partir des SVG et de
`posts.html`.

`pistes-logo/` garde les planches de recherche, pour mémoire.
