export type FlashcardDifficulty = "easy" | "medium" | "hard";
export type ReviewAlgorithm = "sm2" | "fsrs";

export type Flashcard = {
  id: string;
  studyId: string;
  question: string;
  answer: string;
  image?: string;
  sourcePage?: number;
  difficulty: FlashcardDifficulty;
  createdAt: string;
  updatedAt: string;
  correctAnswers: number;
  wrongAnswers: number;
  lastReviewedAt?: string;
  nextReviewAt?: string;
  reviewIntervalDays?: number;
  easeFactor?: number;
  repetitions?: number;
  reviewAlgorithm?: ReviewAlgorithm;
};
