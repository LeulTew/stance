import type { HeatLevel, QuestionCategory } from '../types/stance';

export interface CreateSpark {
  id: string;
  chip: string;
  question: string;
  options: [string, string];
  category: QuestionCategory;
  heatLevel: HeatLevel;
  optionArtIds: [string, string];
}

export const CREATE_SPARKS: CreateSpark[] = [
  {
    id: 'food',
    chip: 'Late night food',
    question: 'late night snack pizza or burger',
    options: ['Pizza', 'Burger'],
    category: 'Food & Drinks',
    heatLevel: 'Chill',
    optionArtIds: ['item:pizza', 'item:burger'],
  },
  {
    id: 'pets',
    chip: 'Pets',
    question: 'best pet dogs or cats',
    options: ['Dogs', 'Cats'],
    category: 'Daily Habits',
    heatLevel: 'Debate',
    optionArtIds: ['item:dog', 'item:cat'],
  },
  {
    id: 'setup',
    chip: 'Setup',
    question: 'main screen phone or pc',
    options: ['Phone', 'PC'],
    category: 'Tech',
    heatLevel: 'Chill',
    optionArtIds: ['item:iphone', 'item:gaming-pc'],
  },
  {
    id: 'gaming',
    chip: 'Console war',
    question: 'late night lobby ps5 or pc',
    options: ['PlayStation', 'PC'],
    category: 'Gaming',
    heatLevel: 'Debate',
    optionArtIds: ['item:playstation', 'item:gaming-pc'],
  },
  {
    id: 'fight',
    chip: '2 AM fight',
    question: 'who wins a gorilla or 100 ducks',
    options: ['Gorilla', '100 ducks'],
    category: '2 AM Debates',
    heatLevel: 'War Zone',
    optionArtIds: ['item:gorilla', 'item:duck'],
  },
  {
    id: 'vibe',
    chip: 'Vibe check',
    question: 'weekend plan stay in or go out',
    options: ['Stay in', 'Go out'],
    category: 'Mindset & Relationships',
    heatLevel: 'Chill',
    optionArtIds: ['obj:crescent-moon', 'obj:sun'],
  },
];
