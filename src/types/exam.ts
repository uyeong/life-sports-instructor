export type ChoiceNumber = 1 | 2 | 3 | 4;

export type AnswerValue = ChoiceNumber | ChoiceNumber[] | null;

export interface ExamOption {
  id: ChoiceNumber;
  text: string;
}

export interface QuestionAsset {
  id: string;
  type: "question-segment";
  path: string;
  pdfPage: number;
  bbox: [number, number, number, number];
  order: number;
}

export interface ExamQuestion {
  id: string;
  number: number;
  prompt: string;
  options: ExamOption[];
  assets: QuestionAsset[];
  answer: AnswerValue;
}

export interface ExamSubject {
  code: string;
  name: string;
  questions: ExamQuestion[];
}

export interface WrittenExam {
  id: string;
  title: string;
  year: number;
  examDate: string;
  license: string;
  type: string;
  sourceFile: string;
  subjects: ExamSubject[];
}
