from pathlib import Path
from app.services.ingestion import chunk_documents, load_file


def test_load_markdown_document():
    path = Path(__file__).parents[1] / "data" / "Sample_kb" / "company_it_handbook.md"
    docs = load_file(path)

    assert docs
    assert "VPN" in docs[0].page_content
    assert docs[0].metadata["source"] == str(path)


def test_chunk_documents_preserves_source_metadata():
    path = Path(__file__).parents[1] / "data" / "Sample_kb" / "service_desk_runbook.md"
    docs = load_file(path)
    chunks = chunk_documents(docs)

    assert chunks
    assert all(chunk.metadata["source"] == str(path) for chunk in chunks)
