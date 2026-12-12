"""Configuración central de Biliscout.

Todas las claves sensibles llegan por variables de entorno (nunca en el código).
"""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # El nombre era provisional en el encargo: se puede cambiar con APP_NAME.
    app_name: str = "Biliscout"
    app_version: str = "1.0.0"
    debug: bool = False

    # Datos
    database_url: str | None = None
    data_dir: Path = Path("./data")
    media_dir: Path = Path("./data/media")
    backup_dir: Path = Path("./data/backups")
    # Copia de seguridad diaria automática (un .zip con datos e imágenes).
    auto_backup_enabled: bool = True
    auto_backup_hour_utc: int = 3
    backup_keep_days: int = 30

    # PostgreSQL: se usan para componer la URL de conexión de forma segura.
    # IMPORTANTE: nunca se construye la URL concatenando la contraseña, porque
    # `openssl rand -base64` puede producir '/' y '+' que rompen la URI.
    postgres_host: str | None = None
    postgres_port: int = 5432
    postgres_db: str = "biliscout"
    postgres_user: str = "biliscout"
    postgres_password: str | None = None

    # Seguridad: si se define, todas las peticiones /api requieren Bearer token.
    api_token: str | None = None
    cors_origins: str = "*"

    # Región de referencia (rareza regional). Asturias por defecto.
    home_region: str = "Asturias"
    home_country: str = "España"
    home_lat: float = 43.36
    home_lon: float = -5.84

    # Integraciones externas (opcionales: la app funciona sin ellas)
    gbif_api_url: str = "https://api.gbif.org/v1"
    gbif_user_agent: str = "Biliscout/1.0 (personal nature Pokedex)"
    ebird_api_key: str | None = None
    ebird_api_url: str = "https://api.ebird.org/v2"
    wikipedia_api_url: str = "https://es.wikipedia.org/w/api.php"
    # Geocodificación inversa: de unas coordenadas a país / región / ciudad.
    # Nominatim (OpenStreetMap) es gratuito y no necesita clave, pero exige un
    # User-Agent identificable y como mucho una petición por segundo; por eso el
    # servidor cachea cada punto y el navegador nunca llama a terceros.
    nominatim_url: str = "https://nominatim.openstreetmap.org"
    geocoding_enabled: bool = True
    wikidata_api_url: str = "https://www.wikidata.org/w/api.php"
    enable_external_lookup: bool = True
    external_timeout_seconds: float = 12.0
    external_cache_hours: int = 24
    # La taxonomía de eBird es un listado fijo de miles de especies: se cachea
    # más tiempo para no gastar el límite de peticiones de la clave.
    ebird_taxonomy_cache_hours: int = 168

    # Imágenes
    max_image_mb: int = 25
    thumbnail_size: int = 480

    # Cliente offline
    sync_max_batch: int = 200

    @property
    def cors_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def sqlalchemy_url(self) -> str:
        """URL de conexión final.

        Prioridad:
          1. `DATABASE_URL` si se define (permite cualquier contraseña, porque
             el operador controla el escapado).
          2. Composición a partir de POSTGRES_* con `URL.create`, que escapa
             automáticamente contraseñas con `/`, `+`, `@`, `:`...
          3. SQLite local (desarrollo y pruebas).
        """
        if self.database_url:
            return self.database_url

        if self.postgres_password:
            from sqlalchemy.engine import URL

            return URL.create(
                drivername="postgresql+psycopg",
                username=self.postgres_user,
                password=self.postgres_password,
                host=self.postgres_host,
                port=self.postgres_port,
                database=self.postgres_db,
            ).render_as_string(hide_password=False)

        return "sqlite:///./data/biliscout.db"


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
