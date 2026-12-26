from datetime import datetime, timezone
from pathlib import Path
from fastapi import APIRouter, UploadFile, File, HTTPException, Header, Query
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from app.core.config import get_settings
from app.rag.workflow import ask
from app.rag.vectorstore import add_documents
from app.services.ingestion import load_file, chunk_documents, SUPPORTED
from app.services.audit import write_audit, read_audit

router = APIRouter(prefix="/api")
settings = get_settings()
MAX_UPLOAD_BYTES = 20 * 1024 * 1024  # 20 MB


class ChatRequest(BaseModel):
    question: str = Field(min_length=2, max_length=3000)


def _list_kb_files() -> list[dict]:
    files = []
    for source_type, folder in [
        ("sample_kb", Path(settings.sample_kb_dir)),
        ("uploaded", Path(settings.upload_dir)),
    ]:
        if not folder.exists():
            continue
        for path in sorted(folder.iterdir()):
            if path.is_file() and path.suffix.lower() in SUPPORTED:
                stat = path.stat()
                files.append(
                    {
                        "name": path.name,
                        "source": source_type,
                        "extension": path.suffix.lower(),
                        "size_bytes": stat.st_size,
                        "modified_at": datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat(),
                    }
                )
    return files


def _index_uploaded_file(dest: Path) -> tuple[int, int]:
    docs = load_file(dest)
    chunks = chunk_documents(docs)
    if not chunks:
        raise ValueError("No extractable text found in document")
    ids = add_documents(chunks)
    return len(chunks), len(ids)


@router.get("/health")
def health():
    kb_files = _list_kb_files()
    return {
        "status": "ok",
        "service": settings.app_name,
        "models": {
            "provider": settings.llm_provider.strip().lower(),
            "ollama": settings.ollama_model,
            "groq": settings.groq_model,
            "embedding_provider": settings.embedding_provider.strip().lower(),
            "embedding": settings.embedding_model,
        },
        "services": {
            "pinecone_configured": bool(settings.pinecone_api_key),
            "groq_configured": bool(settings.groq_api_key),
            "tavily_configured": bool(settings.tavily_api_key),
            "hf_token_configured": bool(settings.huggingfacehub_api_token),
            "pinecone_index": settings.pinecone_index_name,
            "pinecone_namespace": settings.pinecone_namespace,
        },
        "kb_file_count": len(kb_files),
    }


@router.get("/audit")
def audit(limit: int = Query(default=25, ge=1, le=200)):
    items = read_audit(limit=limit)
    return {"items": items, "count": len(items)}


@router.get("/kb")
def knowledge_base():
    files = _list_kb_files()
    return {
        "files": files,
        "count": len(files),
        "index_name": settings.pinecone_index_name,
        "namespace": settings.pinecone_namespace,
        "supported_extensions": sorted(SUPPORTED),
    }


@router.post("/chat")
async def chat(payload: ChatRequest):
    try:
        result = await run_in_threadpool(ask, payload.question)
        write_audit(payload.question, result["source_used"], result.get("trace", []))

        return {
            "answer": result["answer"],
            "source_used": result["source_used"],
            "trace": result.get("trace", []),
            "citations": result.get("citations", []),
            "rewritten_query": result.get("current_query", payload.question),
        }

    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post("/ingest")
async def ingest(file: UploadFile = File(...), x_admin_key: str = Header(default="")):
    if x_admin_key != settings.admin_api_key:
        raise HTTPException(status_code=401, detail="Invalid admin key")

    safe_name = Path(file.filename or "").name
    if not safe_name:
        raise HTTPException(status_code=400, detail="Missing filename")

    suffix = Path(safe_name).suffix.lower()
    if suffix not in SUPPORTED:
        raise HTTPException(status_code=400, detail=f"Supported: {', '.join(sorted(SUPPORTED))}")

    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File exceeds 20 MB limit")

    upload_dir = Path(settings.upload_dir)
    upload_dir.mkdir(parents=True, exist_ok=True)
    dest = upload_dir / safe_name
    dest.write_bytes(data)

    try:
        chunk_count, ids_count = await run_in_threadpool(_index_uploaded_file, dest)
    except ValueError as exc:
        dest.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    return {
        "message": "Document indexed",
        "file": dest.name,
        "chunks": chunk_count,
        "ids_created": ids_count,
    }