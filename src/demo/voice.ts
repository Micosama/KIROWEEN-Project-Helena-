/**
 * Demo mode: one made-up voice note with its transcript cached, so the Dictaphone works
 * with no microphone and no network. All names, emails, phones and numbers are fictional
 * (example.org, a reserved phone range).
 */

export interface SampleVoiceNote {
  id: string;
  label: string;
  /** What speech recognition would have returned, cached. Deliberately unpunctuated in places, like real output. */
  transcript: string;
}

export const SAMPLE_VOICE_NOTE: SampleVoiceNote = {
  id: 'sample-note',
  label: 'Sample voice note (made up)',
  transcript:
    "Okay so I need to ask the council about the garden bin collection. Remember to email the housing office at housing@example.org before 20 February 2027. " +
    "I also have to call 01632 960 456 on Tuesday morning to move my appointment and then don't forget to bring my ID and the form to the meeting at 3pm on 5 March 2027. " +
    'The reference number is 4471. Maybe the weather will be nice.',
};
