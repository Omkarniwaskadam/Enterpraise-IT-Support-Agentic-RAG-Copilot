import time
from pinecone import Pinecone , ServerlessSpec
from langchain_pinecone import PineconeVectorStore
from app.core.config import get_settings

settings = get_settings()


_embeddings = None
_vectorstore = None


def get_embedding_dimension(model_name: str | None = None) -> int:
    name = (model_name or settings.embedding_model or "").strip()
    if not name:
        raise RuntimeError("Embedding model is not configured")

    normalized = name.lower()
    if "all-minilm" in normalized:
        return 384

    raise ValueError(
        f"Unsupported Hugging Face embedding model '{model_name or settings.embedding_model}' for Pinecone."
    )



class _FastEmbedAdapter:
    def __init__(self, model_name: str):
        from fastembed import TextEmbedding

        self._model = TextEmbedding(model_name=model_name)

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return [vec.tolist() for vec in self._model.embed(texts)]

    def embed_query(self, text: str) -> list[float]:
        return next(iter(self._model.embed([text]))).tolist()


def get_embeddings():
    global _embeddings
    if _embeddings is None:
        provider = settings.embedding_provider.strip().lower()
        if provider == "fastembed":
            _embeddings = _FastEmbedAdapter(model_name=settings.embedding_model)
        elif provider == "hf_api":
            if not settings.huggingfacehub_api_token:
                raise RuntimeError("HUGGINGFACEHUB_API_TOKEN is missing for EMBEDDING_PROVIDER=hf_api")
            from langchain_huggingface import HuggingFaceEndpointEmbeddings

            _embeddings = HuggingFaceEndpointEmbeddings(
                model=settings.embedding_model,
                task="feature-extraction",
                huggingfacehub_api_token=settings.huggingfacehub_api_token,
            )
        elif provider == "local":
            from langchain_huggingface import HuggingFaceEmbeddings

            _embeddings = HuggingFaceEmbeddings(
                model_name=settings.embedding_model,
                model_kwargs={"device": "cpu"},
                encode_kwargs={"normalize_embeddings": True},
            )
        else:
            raise ValueError(
                f"Unsupported EMBEDDING_PROVIDER '{settings.embedding_provider}'. Use 'local', 'fastembed', or 'hf_api'."
            )
    return _embeddings




def ensure_index():
    if not settings.pinecone_api_key:
        raise RuntimeError("PINECONE_API_KEY is missing")

    desired_dimension = get_embedding_dimension()
    pc = Pinecone(api_key=settings.pinecone_api_key)
    names = [x["name"] for x in pc.list_indexes()]

    if settings.pinecone_index_name in names:
        index_info = pc.describe_index(settings.pinecone_index_name)
        current_dimension = getattr(index_info, "dimension", None)
        if current_dimension is None and isinstance(index_info, dict):
            current_dimension = index_info.get("dimension")

        if current_dimension is not None and current_dimension != desired_dimension:
            raise RuntimeError(
                f"Pinecone index '{settings.pinecone_index_name}' has dimension "
                f"{current_dimension}, but the configured embedding model requires "
                f"{desired_dimension}. Delete or recreate the index with the required dimension."
            )
    else:
        pc.create_index(
            name=settings.pinecone_index_name,
            dimension=desired_dimension,
            metric="cosine",
            spec=ServerlessSpec(cloud="aws", region="us-east-1"),
        )
        while not pc.describe_index(settings.pinecone_index_name).status["ready"]:
            time.sleep(1)

    return pc.Index(settings.pinecone_index_name)





def get_vectorstore():
    global _vectorstore
    if _vectorstore is None:
        index = ensure_index()
        _vectorstore = PineconeVectorStore(
            index=index,
            embedding=get_embeddings(),
            namespace=settings.pinecone_namespace,
        )
    return _vectorstore



def get_retriever():
    return get_vectorstore().as_retriever(search_kwargs={"k": settings.top_k})



def add_documents(chunks):
    store = get_vectorstore()
    return store.add_documents(chunks)