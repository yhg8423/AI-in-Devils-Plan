"""Build the static spectator site and replay files for Cloudflare Pages."""

from base64 import b64decode
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory

from .benchmark import benchmark_report
from .spectator import ASSETS, PLAY_RESULTS, UI, case_catalog, find_matches, next_match, read_match


OUTPUT = UI / "dist" / "pages"


def write_json(path: Path, data: object, *, images: Path | None = None) -> None:
    content = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    if images is not None:
        def image_url(match: re.Match) -> str:
            image = b64decode(match[1], validate=True)
            asset = images / f"{sha256(image).hexdigest()}.png"
            if not asset.exists():
                asset.write_bytes(image)
            return f"/replays/images/{asset.name}"

        # Images also occur inside JSON-encoded event content and translations.
        content = re.sub(r"data:image/png;base64,([A-Za-z0-9+/]+={0,2})", image_url, content)
    path.write_text(content, encoding="utf-8")


def write_replays(replay_dir: Path) -> None:
    replay_dir.mkdir()
    images = replay_dir / "images"
    images.mkdir()
    write_json(replay_dir / "cases.json", case_catalog(PLAY_RESULTS))
    write_json(replay_dir / "benchmark.json", benchmark_report(PLAY_RESULTS))
    logs = find_matches(PLAY_RESULTS)
    for run_id, log in logs.items():
        run_dir = replay_dir / run_id
        run_dir.mkdir(parents=True, exist_ok=True)
        for language in ("ko", "en"):
            match = read_match(log, language=language)
            if match.get("format") == "match" and match["complete"]:
                match["next_match"] = next_match(PLAY_RESULTS, logs, run_id)
            write_json(run_dir / f"{language}.json", match, images=images)


def main() -> None:
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=OUTPUT.parent) as temp:
        staged = Path(temp) / "pages"
        staged.mkdir()
        subprocess.run(
            ["npm", "run", "build"],
            cwd=UI,
            env={**os.environ, "PAGES_OUTPUT_DIR": str(staged)},
            check=True,
        )
        index, _ = ASSETS["/"]
        html = (UI / index).read_text(encoding="utf-8")
        # Browsers may cache JS and CSS across Pages deployments.
        for name in ("app.css", "app.js"):
            version = sha256((staged / name).read_bytes()).hexdigest()[:12]
            html = html.replace(f'="/{name}"', f'="/{name}?v={version}"')
        (staged / index).write_text(html, encoding="utf-8")
        # A root 404 disables the SPA fallback for unknown replay JSON paths.
        (staged / "404.html").write_text(html, encoding="utf-8")
        (staged / "_headers").write_text(
            "/*\n"
            "  Content-Security-Policy: default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'\n"
            "  X-Content-Type-Options: nosniff\n",
            encoding="utf-8",
        )
        for url, (name, _) in ASSETS.items():
            if url == "/":
                continue
            asset = staged / url[1:]
            if not name.startswith("dist/"):
                shutil.copyfile(UI / name, asset)
            if not asset.is_file():
                raise FileNotFoundError(f"Missing build asset: {url}")
        write_replays(staged / "replays")
        if OUTPUT.exists():
            shutil.rmtree(OUTPUT)
        staged.rename(OUTPUT)
    print(f"Pages site built at {OUTPUT}")


if __name__ == "__main__":
    main()
