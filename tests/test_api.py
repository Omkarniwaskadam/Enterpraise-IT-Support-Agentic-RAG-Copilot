from fastapi.testclient import TestClient
from app.main import app


client = TestClient(app)


def test_home_and_health():
    home = client.get("/")
    assert home.status_code == 200
    assert "NEXUS" in home.text

    health = client.get("/api/health")
    assert health.status_code == 200
    payload = health.json()
    assert payload["status"] == "ok"
    assert payload["models"]["provider"] in {"ollama", "groq"}
    assert "services" in payload
    assert payload["kb_file_count"] >= 2


def test_primary_llm_provider_toggle(monkeypatch):
    from app.rag import workflow

    monkeypatch.setattr(workflow.settings, "llm_provider", "groq")
    monkeypatch.setattr(workflow, "groq_llm", lambda: "GROQ_SENTINEL")
    monkeypatch.setattr(workflow, "ollama_llm", lambda: "OLLAMA_SENTINEL")
    assert workflow.primary_llm() == "GROQ_SENTINEL"

    monkeypatch.setattr(workflow.settings, "llm_provider", "ollama")
    assert workflow.primary_llm() == "OLLAMA_SENTINEL"


def test_embedding_provider_toggle_requires_hf_token(monkeypatch):
    import pytest
    from app.rag import vectorstore

    monkeypatch.setattr(vectorstore, "_embeddings", None)
    monkeypatch.setattr(vectorstore.settings, "embedding_provider", "hf_api")
    monkeypatch.setattr(vectorstore.settings, "huggingfacehub_api_token", "")
    with pytest.raises(RuntimeError, match="HUGGINGFACEHUB_API_TOKEN"):
        vectorstore.get_embeddings()


def test_kb_lists_sample_documents():
    res = client.get("/api/kb")
    assert res.status_code == 200
    payload = res.json()
    names = {f["name"] for f in payload["files"]}
    assert "company_it_handbook.md" in names
    assert "service_desk_runbook.md" in names


def test_audit_endpoint():
    res = client.get("/api/audit?limit=10")
    assert res.status_code == 200
    payload = res.json()
    assert isinstance(payload["items"], list)
    assert payload["count"] == len(payload["items"])


def test_ingest_rejects_invalid_admin_key():
    res = client.post(
        "/api/ingest",
        headers={"X-Admin-Key": "definitely-wrong-key"},
        files={"file": ("note.txt", b"hello world", "text/plain")},
    )
    assert res.status_code == 401
