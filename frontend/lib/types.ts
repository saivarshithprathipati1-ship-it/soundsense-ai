export type Category = "Speech" | "Music" | "Alarm";

export interface Recording {
  id: string;
  filename: string;
  stored_filename: string;
  file_path: string;
  category: Category;
  duration: number;
  file_size: number;
  sample_rate: number;
  channels: number;
  format: string;
  upload_timestamp: string;
  source: string;
  validation_status: "pending" | "valid" | "warning" | "invalid";
  validation_notes: string[];
  file_hash: string;
  audio_hash: string;
  rms_energy: number;
  split_group: string;
  label_history?: LabelHistoryEntry[];
  waveform?: number[];
}

export interface LabelHistoryEntry {
  id: number;
  recording_id: string;
  old_category: string | null;
  new_category: string;
  reason: string;
  changed_at: string;
}

export interface ValidationIssue {
  id?: number;
  recording_id: string | null;
  filename: string | null;
  issue_type: string;
  severity: "error" | "warning";
  message: string;
  related_recording_id: string | null;
}

export interface ValidationRun {
  id: string;
  run_at: string;
  total_checked: number;
  valid_count: number;
  warning_count: number;
  invalid_count: number;
  duplicate_file_count: number;
  duplicate_audio_count: number;
  summary: {
    issue_breakdown?: Record<string, number>;
    ready_for_training_count?: number;
  };
  issues?: ValidationIssue[];
}

export interface EpochMetric {
  epoch: number;
  loss: number;
  accuracy: number;
  val_loss: number;
  val_accuracy: number;
}

export interface TrainingRun {
  id: string;
  status: "queued" | "preparing" | "training" | "completed" | "failed" | "cancelled";
  model_version: string | null;
  started_at: string;
  completed_at: string | null;
  epochs_requested: number;
  current_epoch: number;
  batch_size: number;
  learning_rate: number;
  dataset_count: number;
  train_count: number;
  val_count: number;
  test_count: number;
  class_counts: Record<string, number>;
  history: EpochMetric[];
  final_accuracy: number | null;
  final_val_accuracy: number | null;
  final_loss: number | null;
  final_val_loss: number | null;
  error_message: string | null;
  config: Record<string, unknown>;
}

export interface ModelVersion {
  id: string;
  version: string;
  name: string;
  training_run_id: string | null;
  file_path: string;
  created_at: string;
  architecture: string;
  categories: Category[];
  input_shape: number[];
  train_accuracy: number | null;
  val_accuracy: number | null;
  test_accuracy: number | null;
  f1_score: number | null;
  is_active: boolean;
  status: "ready" | "deployed" | "archived";
  notes: string;
  config: Record<string, unknown>;
}

export interface ClassMetric {
  precision: number;
  recall: number;
  f1_score: number;
  support: number;
}

export interface MisclassifiedSample {
  recording_id: string;
  filename: string;
  true_category: Category;
  predicted_category: Category;
  confidence: number;
}

export interface EvaluationResult {
  id: string;
  model_id: string;
  model_version: string;
  evaluated_at: string;
  dataset_split: string;
  sample_count: number;
  accuracy: number;
  precision_macro: number;
  recall_macro: number;
  f1_macro: number;
  per_class: Record<Category, ClassMetric>;
  confusion_matrix: number[][];
  categories: Category[];
  misclassified: MisclassifiedSample[];
  plot_url: string | null;
}

export interface PredictionResult {
  id: string;
  model_id: string | null;
  model_version: string | null;
  recording_id?: string | null;
  filename: string;
  source: string;
  predicted_category: Category;
  confidence: number;
  low_confidence?: boolean;
  confidence_threshold?: number;
  probabilities: Record<Category, number>;
  inference_time_ms: number;
  duration?: number;
  sample_rate?: number;
  channels?: number;
  waveform?: number[];
  created_at: string;
  feedback_status: "none" | "confirmed" | "corrected";
  corrected_category?: Category | null;
  has_audio: boolean;
}

export interface ActivityLog {
  id: number;
  event_type: string;
  title: string;
  description: string;
  status: "info" | "success" | "warning" | "error";
  created_at: string;
}

export interface OverviewData {
  total_recordings: number;
  speech_recordings: number;
  music_recordings: number;
  alarm_recordings: number;
  category_counts: Record<Category, number>;
  validation_counts: Record<string, number>;
  latest_validation: ValidationRun | null;
  active_model: ModelVersion | null;
  latest_training: TrainingRun | null;
  latest_evaluation: EvaluationResult | null;
  prediction_count: number;
  prediction_distribution: Record<Category, number>;
  model_accuracy_history: Array<{
    version: string;
    train_accuracy: number | null;
    val_accuracy: number | null;
    test_accuracy: number | null;
    f1_score: number | null;
    created_at: string;
  }>;
  prediction_history: Array<{
    id: string;
    filename: string;
    predicted_category: Category;
    confidence: number;
    source: string;
    created_at: string;
    inference_time_ms: number;
  }>;
  split_distribution: Record<string, number>;
  source_distribution: Record<string, number>;
  recent_activity: ActivityLog[];
}

export interface AppSettings {
  sample_rate: number;
  clip_duration_sec: number;
  n_mels: number;
  n_fft: number;
  hop_length: number;
  min_duration_sec: number;
  max_duration_sec: number;
  min_sample_rate: number;
  silence_rms_threshold: number;
  default_epochs: number;
  default_batch_size: number;
  default_learning_rate: number;
  validation_split: number;
  test_split: number;
  confidence_threshold: number;
  auto_validate_on_upload: boolean;
  save_live_predictions: boolean;
}
