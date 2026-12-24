import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider';

const istTime = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
});

/** Tells the owner that somebody had the right password but no code. It waits for an answer. */
export function UnfinishedSignInDialog() {
  const { unfinished, clearUnfinished } = useAuth();
  const navigate = useNavigate();
  if (!unfinished) return null;
  const last = istTime.format(new Date(unfinished.lastAt));
  return (
    <Dialog open maxWidth="xs" aria-describedby="unfinished-sign-in">
      <DialogTitle>Did you try to sign in?</DialogTitle>
      <DialogContent id="unfinished-sign-in">
        <DialogContentText>
          {unfinished.count === 1
            ? `On ${last} somebody typed your password, but not the code from your phone.`
            : `Since your last visit, somebody typed your password ${unfinished.count} times, but not the code from your phone. The last time was on ${last}.`}
        </DialogContentText>
        <DialogContentText sx={{ mt: 1.5 }}>
          If this was not you, somebody knows your password. They did not get in, but choose a new
          password now.
        </DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={clearUnfinished}>It was me</Button>
        <Button
          variant="contained"
          onClick={() => {
            clearUnfinished();
            navigate('/change-password');
          }}
        >
          Change my password
        </Button>
      </DialogActions>
    </Dialog>
  );
}
