"""Read-only check for obtaining BMS cookies without launching a browser."""
from curl_cffi import requests


def main():
    host = "in" + chr(46) + "bookmyshow" + chr(46) + "com"
    urls = (
        ("home", f"https://{host}/explore/home/chennai"),
        (
            "layout",
            f"https://{host}/movies/chen/seat-layout/ET00122526/INTO/93857/20261205",
        ),
    )
    session = requests.Session(impersonate="chrome")

    for label, url in urls:
        try:
            response = session.get(url, timeout=25, allow_redirects=True)
            cookie_names = sorted(set(session.cookies.keys()))
            print(
                f"{label}: status={response.status_code}, "
                f"bytes={len(response.content)}, cookies={cookie_names}"
            )
        except Exception as error:
            print(f"{label}: {type(error).__name__}: {error}")


if __name__ == "__main__":
    main()
