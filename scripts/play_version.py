import json
import re
from urllib.request import Request, urlopen

APP_ID = "com.bandainamcoent.idolmaster_gakuen"
SCRIPT = re.compile(r"AF_initDataCallback[\s\S]*?</script")
KEY = re.compile(r"(ds:.*?)'")
VALUE = re.compile(r"data:([\s\S]*?), sideChannel: \{\}\}\);</")


def lookup(source, indexes):
    for index in indexes:
        source = source[index]
    return source


request = Request(
    f"https://play.google.com/store/apps/details?id={APP_ID}&hl=en",
    headers={"User-Agent": "Mozilla/5.0"},
)
with urlopen(request, timeout=30) as response:
    page = response.read().decode("utf-8")

datasets = {}
for script in SCRIPT.findall(page):
    keys = KEY.findall(script)
    values = VALUE.findall(script)
    if keys and values:
        datasets[keys[0]] = json.loads(values[0])

try:
    print(lookup(datasets["ds:5"], [1, 2, 140, 0, 0, 0]))
except (KeyError, IndexError, TypeError):
    raise SystemExit("Could not determine the Google Play version.")
