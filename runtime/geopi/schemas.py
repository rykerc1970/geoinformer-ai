from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field


class VerificationPatchRequest(BaseModel):
    user_verification_status: Literal["unverified", "confirmed", "corrected", "rejected"]
    corrected_specimen_id: str | None = None
    notes: str | None = Field(default=None, max_length=1000)


class ClearHistoryRequest(BaseModel):
    confirm: str


class ScaleTareRequest(BaseModel):
    confirm: bool
    allow_pan_shift: bool = False


class ScaleCalibrationRequest(BaseModel):
    known_mass_g: float = Field(..., gt=0.0, le=1000.0)
    confirm: bool
    operator_note: str = Field(default="", max_length=300)
    zero_offset_counts_override: float | None = None