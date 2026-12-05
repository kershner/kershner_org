import os
from pathlib import Path
import shutil
import subprocess
import sys

from django.conf import settings
from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = "Start the local kershner.org Django server, Celery worker, and Sass watcher."

    def handle(self, *args, **options):
        services = []
        try:
            if os.environ.get("RUN_MAIN") == "true":
                sass = shutil.which("sass")
                if sass is None:
                    raise CommandError("Sass was not found. Install it with: npm install -g sass")

                sass_command = [sass]
                # Run npm's Windows shim directly through Node so cleanup stops the watcher itself.
                sass_script = Path(sass).parent / "node_modules" / "sass" / "sass.js"
                if os.name == "nt" and sass_script.is_file():
                    node = shutil.which("node")
                    if node is None:
                        raise CommandError("Node.js is required to run the installed Sass compiler.")
                    sass_command = [node, str(sass_script)]

                services.append(subprocess.Popen([
                    *sass_command, "--watch", "--style=compressed", "--no-source-map",
                    "static/sass:static/css",
                ], cwd=settings.BASE_DIR))
                services.append(subprocess.Popen([
                    sys.executable, "-m", "celery", "-A", "kershner", "worker",
                    "--pool=solo", "--loglevel=info",
                ], cwd=settings.BASE_DIR))
                self.stdout.write(self.style.SUCCESS("kershner.org development services are ready."))
                self.stdout.write("Site: http://127.0.0.1:8000/")
                self.stdout.write("Sass: watching static/sass and rebuilding static/css on changes.")

            call_command("runserver", "127.0.0.1:8000")
        except OSError as exc:
            raise CommandError(f"Could not start development services: {exc}") from exc
        finally:
            for service in services:
                if service.poll() is None:
                    service.terminate()
            for service in services:
                try:
                    service.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    service.kill()
                    service.wait()
