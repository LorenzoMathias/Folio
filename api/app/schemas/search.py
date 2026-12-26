import enum
import uuid
from typing import Literal

from pydantic import BaseModel, Field, field_validator


class SearchMode(enum.StrEnum):
    HYBRID = "hybrid"
    FULLTEXT = "fulltext"
    SEMANTIC = "semantic"


MatchedBy = Literal["fulltext", "semantic"]


class SearchRequest(BaseModel):
    q: str = Field(min_length=1, max_length=500)
    mode: SearchMode = SearchMode.HYBRID
    department_id: uuid.UUID | None = None
    document_id: uuid.UUID | None = None
    limit: int = Field(default=10, ge=1, le=50)

    @field_validator("q")
    @classmethod
    def strip_query(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("query must not be blank")
        return stripped


class SearchResultItem(BaseModel):
    document_id: uuid.UUID
    document_title: str
    department_id: uuid.UUID
    page_number: int
    chunk_index: int
    content: str
    score: float
    matched_by: list[MatchedBy]


class SearchResponse(BaseModel):
    query: str
    mode: SearchMode
    total: int
    items: list[SearchResultItem]
