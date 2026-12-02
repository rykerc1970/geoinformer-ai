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

class WifiConnectRequest(BaseModel):
    ssid: str | None = None
    password: str | None = None
    profile_name: str | None = None
    hidden: bool = False
    autoconnect: bool = True


class WifiUpdateRequest(BaseModel):
    profile_name: str
    ssid: str | None = None
    password: str | None = None
    autoconnect: bool | None = None
    priority: int | None = None


class ScaleConfigRequest(BaseModel):
    dt_bcm: int
    sck_bcm: int
    polarity_inverted: bool = False
    rate_sps: int = 10
    channel: str = "A"
    gain: int = 128


class PowerActionRequest(BaseModel):
    action: str
    confirm: str
