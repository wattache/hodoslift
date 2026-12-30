"""La date du jour, à Paris.

Le conteneur tourne en UTC : entre minuit et deux heures, `date.today()` y rend la
veille. La base, elle, est réglée sur Europe/Paris (`current_date`).
"""

from datetime import date, datetime
from zoneinfo import ZoneInfo

_PARIS = ZoneInfo("Europe/Paris")


def aujourd_hui() -> date:
    return datetime.now(_PARIS).date()
