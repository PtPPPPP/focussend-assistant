export class GenerationGate {
  private generation = 0;

  next(): number {
    this.generation += 1;
    return this.generation;
  }

  isCurrent(value: number): boolean {
    return value === this.generation;
  }
}
