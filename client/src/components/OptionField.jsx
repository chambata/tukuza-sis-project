import React from 'react';
import { Autocomplete, TextField } from '@mui/material';

/**
 * A dropdown that can also be typed into. Picking from the list fills it in;
 * typing something not on the list is still accepted (and an already-saved
 * value not on the list still displays), which a strict <select> can't do.
 */
export default function OptionField({ label, value, onChange, options, ...textFieldProps }) {
  return (
    <Autocomplete
      freeSolo
      forcePopupIcon   // show the dropdown arrow (hidden by default for type-in lists)
      openOnFocus      // clicking into the field opens the list straight away
      fullWidth
      options={options}
      value={value == null ? '' : String(value)}
      onChange={(_e, v) => onChange(v == null ? '' : String(v))}
      onInputChange={(_e, v, reason) => { if (reason === 'input') onChange(v); }}
      renderInput={(params) => <TextField {...params} label={label} {...textFieldProps} />}
    />
  );
}
