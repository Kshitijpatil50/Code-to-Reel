export const SHARED_LIMITS = {
  /** Default character budget for packed repository context sent to the server */
  defaultPackCharBudget: 70_000,
  /** Absolute maximum character budget accepted by the server */
  maxPackCharBudget: 120_000,
  /** Maximum lines allowed in a single file before truncation marker */
  maxLinesPerFile: 450,
  /** Maximum characters allowed in a single file before truncation marker */
  maxCharsPerFile: 14_000,
  /** Maximum files packed into the screenplay context */
  maxPackedFiles: 40,
  /** Maximum number of commits requested from GitHub */
  maxCommits: 50,
  /** Maximum lines shown in a code_focus excerpt */
  maxCodeFocusLines: 18,
  /** Maximum nodes shown in a graph scene before grouping */
  maxGraphNodes: 12,
  /** Maximum user question length for Ask the Director */
  maxQuestionLength: 400,
  /** Maximum text length accepted per TTS clip request */
  maxSpeechTextLength: 1_200,
  /** Minimum and maximum screenplay scenes */
  minScenes: 5,
  maxScenes: 14,
} as const;
