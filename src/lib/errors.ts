export class PaymentTooLowError extends Error {
  constructor(message: string) {
    super(message);
    Object.setPrototypeOf(this, PaymentTooLowError.prototype);
    this.name = 'PaymentTooLowError';
  }
}

export class NegativeContributionError extends Error {
  constructor(message: string) {
    super(message);
    Object.setPrototypeOf(this, NegativeContributionError.prototype);
    this.name = 'NegativeContributionError';
  }
}

export class NegativeWithdrawalError extends Error {
  constructor(message: string) {
    super(message);
    Object.setPrototypeOf(this, NegativeWithdrawalError.prototype);
    this.name = 'NegativeWithdrawalError';
  }
}

export class InvalidTaxBracketsError extends Error {
  constructor(message: string) {
    super(message);
    Object.setPrototypeOf(this, InvalidTaxBracketsError.prototype);
    this.name = 'InvalidTaxBracketsError';
  }
}

export class InvalidTaxInputError extends Error {
  constructor(message: string) {
    super(message);
    Object.setPrototypeOf(this, InvalidTaxInputError.prototype);
    this.name = 'InvalidTaxInputError';
  }
}

export class UnsolvableGrossUpError extends Error {
  constructor(message: string) {
    super(message);
    Object.setPrototypeOf(this, UnsolvableGrossUpError.prototype);
    this.name = 'UnsolvableGrossUpError';
  }
}

export class InvalidScheduleEventError extends Error {
  constructor(message: string) {
    super(message);
    Object.setPrototypeOf(this, InvalidScheduleEventError.prototype);
    this.name = 'InvalidScheduleEventError';
  }
}
