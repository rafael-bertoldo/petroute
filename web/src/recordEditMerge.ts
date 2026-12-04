export type RecordEditDirtyFields = {
  address: boolean;
  observations: boolean;
  paymentStatus: boolean;
  outstandingAmount: boolean;
  pets: boolean;
};

export function mergeRecordEditField<T>(localValue: T, serverValue: T, dirty: boolean): T {
  return dirty ? localValue : serverValue;
}
