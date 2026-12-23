import { describe, expect, it } from 'vitest';
import { compareNames } from './name-check';

describe('compareNames', () => {
  it.each([
    ['Rohan Malhotra', 'Rohan Malhotra'],
    ['  rohan   MALHOTRA ', 'Rohan Malhotra'],
    ['Mr. Rohan Malhotra', 'Rohan Malhotra'],
    ['Asha Rao', 'Dr Asha Rao'],
    ['Joel DSouza', "Joel D'Souza"],
    ['Anand Desh-Pande', 'Anand Deshpande'],
    ['René Fernandes', 'Rene Fernandes'],
    ['A.K. Sharma', 'A K Sharma'],
    ['Miss', 'Miss'],
  ])('matches %s with the account of %s', (typed, onAccount) => {
    expect(compareNames(typed, onAccount)).toBe('MATCH');
  });

  it.each([
    ['Priya Deshmuk', 'Priya Deshmukh'],
    ['Pirya Deshmukh', 'Priya Deshmukh'],
    ['riya Deshmukh', 'Priya Deshmukh'],
    ['Malhotra Rohan', 'Rohan Malhotra'],
    ['R Malhotra', 'Rohan Malhotra'],
    ['Rohan', 'Rohan Malhotra'],
    ['Rohan Malhotra', 'Rohan Kumar Malhotra'],
    ['MS Dhoni', 'Mahendra Singh Dhoni'],
    ['Raj Behera', 'Rajesh Behera'],
    ['Puja Laxman', 'Pooja Lakshman'],
    ['Mohd Yusuf Khan', 'Mohammed Yusuf Khan'],
    ['Anand Desh Pandey', 'Anand Deshpande'],
  ])('calls %s close to the account of %s', (typed, onAccount) => {
    expect(compareNames(typed, onAccount)).toBe('CLOSE');
    expect(compareNames(onAccount, typed)).toBe('CLOSE');
  });

  it.each([
    ['Rohan Malhotra', 'Priya Deshmukh'],
    ['Priya Sharma', 'Priya Deshmukh'],
    ['Suresh Nair', 'Ramesh Nair'],
    ['Amit Das', 'Amit Deshmukh'],
    ['R M', 'Rohan Malhotra'],
    ['Mom', 'Sunita Rao'],
    ['--', 'Sunita Rao'],
  ])('does not match %s with the account of %s', (typed, onAccount) => {
    expect(compareNames(typed, onAccount)).toBe('NO_MATCH');
    expect(compareNames(onAccount, typed)).toBe('NO_MATCH');
  });

  it('never rejects a name because of one typing mistake', () => {
    const letters = 'abcdefghijklmnopqrstuvwxyz';
    for (const name of ['Rohan Malhotra', 'Asha Rao', 'Lakshmi Pillai', 'Om Jha']) {
      const mistakes = new Set<string>();
      for (let at = 0; at <= name.length; at++) {
        const [before, after] = [name.slice(0, at), name.slice(at)];
        mistakes.add(before + after.slice(1));
        mistakes.add(before + after.charAt(1) + after.charAt(0) + after.slice(2));
        for (const letter of letters) {
          mistakes.add(before + letter + after);
          mistakes.add(before + letter + after.slice(1));
        }
      }
      expect([...mistakes].filter((typed) => compareNames(typed, name) === 'NO_MATCH')).toEqual([]);
    }
  });

  it('knows most names that are spelled in two ways', () => {
    const spellings =
      'Lakshmi/Laxmi Pooja/Puja Geeta/Gita Deepak/Dipak Deepika/Dipika Sangeeta/Sangita Meena/Mina Meera/Mira Seema/Sima Sunita/Suneeta Sunil/Suneel Sameer/Samir Sandeep/Sandip Pradeep/Pradip Vijay/Bijay Vikram/Bikram Shweta/Sweta Swati/Swathi Jyoti/Jyothi Kavita/Kavitha Karthik/Kartik Srinivas/Shrinivas Subhash/Subash Santosh/Santhosh Sarita/Saritha Shreya/Shriya Mohammed/Mohammad Mohammed/Muhammad Mohammed/Mohd Mohammed/Md Yusuf/Yousuf Zainab/Zaynab Ayesha/Aisha Farhan/Farhaan Ishaan/Ishan Aarav/Arav Venkatesh/Venkatesha Agarwal/Aggarwal Agarwal/Agrawal Ahmed/Ahmad Banerjee/Banerji Bhat/Bhatt Bhattacharya/Bhattacharjee Chakraborty/Chakravarty Chakraborty/Chakrabarti Chaudhary/Choudhary Chaudhary/Choudhury Chaudhary/Chowdhury Chauhan/Chouhan Das/Dass Dubey/Dube Fernandes/Fernandez Goyal/Goel Hussain/Husain Hussain/Hussein Iyer/Aiyar Kapoor/Kapur Mathew/Mathews Mishra/Misra Mukherjee/Mukerjee Mukherjee/Mukerji Murthy/Murty Murthy/Moorthy Naidu/Naidoo Pandey/Pande Pillai/Pillay Qureshi/Quraishi Reddy/Reddi Roy/Ray Shaikh/Sheikh Shaikh/Shaik Siddiqui/Siddiqi Siddiqui/Siddique Sinha/Singha Srivastava/Shrivastava Srivastava/Srivastav Subramanian/Subramaniam Subramanian/Subrahmanyam Thakur/Thakor Tiwari/Tewari Tripathi/Tripathy Varma/Verma Dixit/Dikshit';
    const missed = spellings.split(' ').filter((pair) => {
      const [one, other] = pair.split('/').map((name) => `${name} N`);
      return compareNames(one!, other!) === 'NO_MATCH';
    });
    // Known limits: these seven are too different to tell from another person's name.
    expect(missed).toEqual([
      'Ayesha/Aisha',
      'Bhattacharya/Bhattacharjee',
      'Chaudhary/Chowdhury',
      'Goyal/Goel',
      'Iyer/Aiyar',
      'Mukherjee/Mukerji',
      'Subramanian/Subrahmanyam',
    ]);
  });

  it('tells people apart who share a first name or a surname', () => {
    const firstNames =
      'Aarav Aditi Ajay Akash Amit Anand Anil Anita Anjali Ankit Arjun Arun Asha Ashok Ayesha Deepak Dev Dinesh Divya Farhan Ganesh Gaurav Geeta Harish Harpreet Imran Ishaan Jyoti Karan Karthik Kavita Kiran Krishna Lakshmi Mahesh Manish Manoj Meena Meera Mohammed Mohan Mukesh Naresh Neha Nikhil Nitin Pooja Pradeep Prakash Priya Priyanka Rahul Raj Rajesh Rakesh Ramesh Ravi Rekha Ritu Rohan Rohit Sachin Sameer Sandeep Sanjay Sarita Shreya Shweta Sneha Srinivas Sunil Sunita Suresh Swati Tanvi Uma Usha Varun Vijay Vikram Vinod Vishal Yusuf';
    const surnames =
      'Agarwal Ahmed Ali Ansari Arora Banerjee Bansal Behera Bhat Bhattacharya Bose Chatterjee Chaudhary Chauhan Chavan Das Desai Deshmukh Deshpande Dey Dubey Fernandes Gandhi Ghosh Gill Gowda Goyal Gupta Hegde Hussain Iyengar Iyer Jain Jha Joshi Kapoor Kaur Khan Khanna Kulkarni Kumar Malhotra Mathew Mehra Mehrotra Mehta Menon Mishra Mukherjee Murthy Nair Naidu Nayak Pandey Patel Patil Pillai Prasad Qureshi Rao Rathore Reddy Roy Saha Saxena Sen Sethi Shah Shaikh Sharma Shenoy Shetty Shukla Siddiqui Singh Sinha Srivastava Subramanian Thakur Thomas Tiwari Tripathi Varma Verma Yadav';
    const alike = (names: string, person: (name: string) => string) =>
      names.split(' ').flatMap((name, index, all) =>
        all.slice(index + 1).flatMap((other) => {
          const result = compareNames(person(name), person(other));
          expect(result).not.toBe('MATCH');
          return result === 'CLOSE' ? [`${name}/${other}`] : [];
        }),
      );

    // Known limits: these differ by one letter, or one is the start of the other.
    expect(alike(firstNames, (name) => `${name} Kulkarni`)).toEqual([
      'Arjun/Arun',
      'Arun/Varun',
      'Asha/Usha',
      'Karan/Kiran',
      'Meena/Meera',
      'Mohan/Rohan',
      'Neha/Sneha',
      'Priya/Priyanka',
      'Raj/Rajesh',
      'Rajesh/Rakesh',
      'Rajesh/Ramesh',
      'Rakesh/Ramesh',
    ]);
    expect(alike(surnames, (name) => `Nikhil ${name}`)).toEqual([
      'Bhat/Bhattacharya',
      'Khan/Khanna',
      'Mehra/Mehta',
      'Patel/Patil',
      'Varma/Verma',
    ]);
  });
});
