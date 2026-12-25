import type { CarId } from './types';

export interface CarSpec {
  id: CarId;
  name: string;
  character: string;
  color: number;
  topSpeed: number;
  acceleration: number;
  handling: number;
  grip: number;
  description: string;
}

export const CAR_OPTIONS: readonly CarSpec[] = [
  {
    id: 'neon',
    name: 'NEON GT',
    character: 'ALEX · 夜貓',
    color: 0x36e6ff,
    topSpeed: 52,
    acceleration: 23,
    handling: 1.5,
    grip: 7.8,
    description: 'Balanced all-rounder with precise grip',
  },
  {
    id: 'harbour',
    name: 'HARBOUR V8',
    character: 'MARY · 海灣',
    color: 0xff4fa3,
    topSpeed: 58,
    acceleration: 20,
    handling: 1.35,
    grip: 7.2,
    description: 'High top speed and muscle-car stability',
  },
  {
    id: 'drift',
    name: 'DRIFT KING',
    character: 'KEN · 飄移',
    color: 0xffd166,
    topSpeed: 48,
    acceleration: 27,
    handling: 1.85,
    grip: 5.8,
    description: 'Explosive acceleration and loose drift handling',
  },
] as const;

export function getCarSpec(id: CarId): CarSpec {
  return CAR_OPTIONS.find((car) => car.id === id) ?? CAR_OPTIONS[0];
}
