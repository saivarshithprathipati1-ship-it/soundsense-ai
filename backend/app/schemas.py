from typing import Any, Literal
from pydantic import BaseModel, Field

CategoryType = Literal["Speech", "Music", "Alarm"]


class RecordingUpdate(BaseModel):
    category: CategoryType
    reason: str = Field(default="Manual label correction", max_length=250)


class TrainingRequest(BaseModel):
    epochs: int = Field(default=15, ge=2, le=200)
    batch_size: int = Field(default=16, ge=2, le=128)
    learning_rate: float = Field(default=0.001, gt=0.0, le=0.1)
    validation_split: float = Field(default=0.2, ge=0.1, le=0.4)
    test_split: float = Field(default=0.15, ge=0.0, le=0.3)
    use_augmentation: bool = Field(default=True)
    model_name: str = Field(default="SoundSense CNN", max_length=100)
    notes: str = Field(default="", max_length=500)


class EvaluationRequest(BaseModel):
    model_id: str
    dataset_split: Literal["all", "valid_only", "test_split"] = "valid_only"


class PredictionFeedbackRequest(BaseModel):
    action: Literal["confirm", "correct"]
    corrected_category: CategoryType | None = None
    add_to_dataset: bool = True


class ModelDeployRequest(BaseModel):
    notes: str | None = None


class SettingsUpdate(BaseModel):
    settings: dict[str, Any]
