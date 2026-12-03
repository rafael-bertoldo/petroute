type StateMessageProps = {
  message: string;
  tone?: 'info' | 'error';
  action?: { label: string; onClick: () => void };
};

export default function StateMessage({ message, tone = 'info', action }: StateMessageProps) {
  return (
    <div
      className={`state-message state-message-${tone}`}
      role={tone === 'error' ? 'alert' : 'status'}
    >
      <p>{message}</p>
      {action && (
        <button type="button" className="secondary-button" onClick={action.onClick}>
          {action.label}
        </button>
      )}
    </div>
  );
}
