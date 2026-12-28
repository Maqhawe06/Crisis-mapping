import React, { useState, act } from 'react';
import { createRoot } from 'react-dom/client';
import ContactModal from './ContactModal';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function TestHarness({ initialOpen = false, onSuccess, unmountTriggerOnOpen = false }) {
  const [isOpen, setIsOpen] = useState(initialOpen);
  const [showTrigger, setShowTrigger] = useState(true);

  return (
    <div>
      <a href="#outside" id="outside-link">
        Outside Link
      </a>
      {showTrigger && (
        <button
          type="button"
          id="open-modal-trigger"
          onClick={() => {
            setIsOpen(true);
            if (unmountTriggerOnOpen) {
              setShowTrigger(false);
            }
          }}
        >
          Contact
        </button>
      )}
      <ContactModal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        onSuccess={onSuccess}
      />
    </div>
  );
}

describe('ContactModal accessibility and behavior', () => {
  let container;
  let root;
  const originalFetch = global.fetch;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    global.fetch = originalFetch;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  function render(ui) {
    act(() => {
      root.render(ui);
    });
  }

  function click(element) {
    act(() => {
      element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
  }

  function setInputValue(input, value) {
    const prototype = Object.getPrototypeOf(input);
    const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value');
    act(() => {
      descriptor.set.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }

  function pressKey(key, options = {}) {
    act(() => {
      const event = new KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
        ...options,
      });
      document.dispatchEvent(event);
    });
  }

  test('renders dialog ARIA semantics, accessible close button name, and hides decorative icons', () => {
    render(<TestHarness initialOpen />);

    const dialog = container.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-labelledby')).toBe('contact-modal-title');

    const title = container.querySelector('#contact-modal-title');
    expect(title).not.toBeNull();
    expect(title.tagName).toBe('H2');
    expect(title.textContent).toContain('Stay Informed');

    const closeButton = container.querySelector('.close-button');
    expect(closeButton).not.toBeNull();
    expect(closeButton.getAttribute('type')).toBe('button');
    expect(closeButton.getAttribute('aria-label')).toBe('Close modal');

    const decorativeSvgs = dialog.querySelectorAll('svg');
    expect(decorativeSvgs.length).toBeGreaterThan(0);
    decorativeSvgs.forEach((svg) => {
      expect(svg.getAttribute('aria-hidden')).toBe('true');
    });
  });

  test('moves initial focus into dialog on open and restores focus to trigger on close', () => {
    render(<TestHarness />);

    const trigger = container.querySelector('#open-modal-trigger');
    act(() => {
      trigger.focus();
    });
    expect(document.activeElement).toBe(trigger);

    click(trigger);

    const dialog = container.querySelector('[role="dialog"]');
    const closeButton = container.querySelector('.close-button');
    expect(dialog).not.toBeNull();
    expect(document.activeElement).toBe(closeButton);

    click(closeButton);

    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  test('handles detached trigger gracefully on close without throwing', () => {
    render(<TestHarness unmountTriggerOnOpen />);

    const trigger = container.querySelector('#open-modal-trigger');
    act(() => {
      trigger.focus();
    });
    click(trigger);

    expect(container.querySelector('#open-modal-trigger')).toBeNull();
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();

    expect(() => {
      pressKey('Escape');
    }).not.toThrow();
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  test('closes modal on Escape key and resets form fields', () => {
    render(<TestHarness />);

    const trigger = container.querySelector('#open-modal-trigger');
    act(() => {
      trigger.focus();
    });
    click(trigger);

    const nameInput = container.querySelector('input[name="name"]');
    setInputValue(nameInput, 'Jane Doe');
    expect(nameInput.value).toBe('Jane Doe');

    pressKey('Escape');

    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    // Reopen and verify form state was reset
    click(trigger);
    expect(container.querySelector('input[name="name"]').value).toBe('');
  });

  test('traps Tab and Shift+Tab focus within the modal controls', () => {
    render(<TestHarness />);

    const trigger = container.querySelector('#open-modal-trigger');
    act(() => {
      trigger.focus();
    });
    click(trigger);

    const closeButton = container.querySelector('.close-button');
    const submitButton = container.querySelector('button[type="submit"]');
    const outsideLink = container.querySelector('#outside-link');

    // Initial focus is on first focusable control (closeButton)
    expect(document.activeElement).toBe(closeButton);

    // Shift+Tab from first control wraps to last control (submitButton)
    pressKey('Tab', { shiftKey: true });
    expect(document.activeElement).toBe(submitButton);

    // Tab from last control wraps back to first control (closeButton)
    pressKey('Tab');
    expect(document.activeElement).toBe(closeButton);

    // If focus is somehow outside, Tab brings it back inside the modal
    act(() => {
      outsideLink.focus();
    });
    pressKey('Tab');
    expect(document.activeElement).toBe(closeButton);
  });

  test('keeps confirmation open for manual dismissal via Done button and moves focus to Done', async () => {
    jest.useFakeTimers();
    const onSuccess = jest.fn();
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ contact: { id: 1, name: 'Jane Doe', email: 'jane@example.com' } }),
    });

    render(<TestHarness onSuccess={onSuccess} />);

    const trigger = container.querySelector('#open-modal-trigger');
    act(() => {
      trigger.focus();
    });
    click(trigger);

    setInputValue(container.querySelector('input[name="name"]'), 'Jane Doe');
    setInputValue(container.querySelector('input[name="email"]'), 'jane@example.com');

    const form = container.querySelector('form.contact-form');
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });

    expect(onSuccess).toHaveBeenCalledTimes(1);

    const statusRegion = container.querySelector('.success-message[role="status"]');
    expect(statusRegion).not.toBeNull();
    expect(statusRegion.textContent).toContain('Thank you for registering!');

    const doneButton = Array.from(container.querySelectorAll('button')).find(
      (btn) => btn.textContent.trim() === 'Done'
    );
    expect(doneButton).not.toBeNull();
    expect(doneButton.getAttribute('type')).toBe('button');
    expect(document.activeElement).toBe(doneButton);

    // Verify modal does NOT auto-close after 2000ms (or 5000ms)
    act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(container.querySelector('.success-message[role="status"]')).not.toBeNull();

    // Verify Tab wraps between Close and Done in confirmation state
    const closeButton = container.querySelector('.close-button');
    pressKey('Tab');
    expect(document.activeElement).toBe(closeButton);
    pressKey('Tab', { shiftKey: true });
    expect(document.activeElement).toBe(doneButton);

    // Manually dismiss with Done button and verify focus restoration + state reset
    click(doneButton);
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    // Reopen and verify form is shown again (success state reset)
    click(trigger);
    expect(container.querySelector('form.contact-form')).not.toBeNull();
    expect(container.querySelector('input[name="name"]').value).toBe('');
  });
});
