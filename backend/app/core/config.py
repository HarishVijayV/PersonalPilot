from pydantic_settings import BaseSettings, SettingsConfigDict
from pathlib import Path


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[2] / ".env", extra="ignore"
    )
    app_env: str = "development"
    database_url: str = "sqlite:///./data/workspace.db"
    jwt_secret_key: str = "local-development-change-before-deployment"
    token_encryption_key: str = ""
    admin_setup_token: str = ""
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 15
    refresh_token_expire_days: int = 7
    cookie_secure: bool = False
    cookie_domain: str = "localhost"
    frontend_url: str = "http://localhost:3000"
    frontend_aliases: str = ""
    registration_open: bool = True
    max_users: int = 50
    resume_workspace_enabled: bool = False
    gmail_inbox_sync_enabled: bool = False
    google_client_id: str = ""
    google_client_secret: str = ""
    google_picker_api_key: str = ""
    google_project_number: str = ""
    github_client_id: str = ""
    github_client_secret: str = ""
    google_redirect_uri: str = "http://localhost:3000/api/drive/callback"
    fireworks_api_key: str = ""
    openai_api_key: str = ""
    masking_provider: str = "modal"
    masking_api_url: str = ""
    masking_api_token: str = ""
    modal_masker_app: str = "private-masker"
    modal_masker_function: str = "mask_text"
    local_masker_url: str = "http://127.0.0.1:8011"
    local_masker_token: str = ""
    local_pairing_key: str = ""
    local_llama_url: str = "http://masker:8080"
    local_llama_token: str = ""
    embedding_model: str = "BAAI/bge-small-en-v1.5"
    embedding_cache_dir: str = "./data/embeddings"
    max_documents_per_user: int = 30
    max_chunks_per_user: int = 3000
    max_upload_bytes: int = 3 * 1024 * 1024

    @property
    def google_oauth_configured(self):
        return bool(self.google_client_id and self.google_client_secret)


settings = Settings()
